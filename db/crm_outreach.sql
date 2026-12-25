-- Find leads, emails: each company's own mailbox, emails approved before sending,
-- a daily limit, unsubscribes, and saved campaigns. Run after crm_directory_fields.sql.
-- The mailbox password is kept in Supabase Vault and is never sent back to the browser.

create table if not exists public.crm_mailboxes (
  account_id  uuid primary key,
  from_name   text not null,
  from_email  text not null,
  host        text not null,
  username    text not null,
  secret_id   uuid not null,
  address     text not null,  -- postal address, shown under every email
  daily_limit int  not null default 20 check (daily_limit between 1 and 100),
  updated_by  uuid,
  updated_at  timestamptz not null default now()
);
alter table public.crm_mailboxes enable row level security;  -- no policies: only the functions below
revoke all on public.crm_mailboxes from anon, authenticated;

create table if not exists public.crm_email_optouts (
  account_id uuid not null,
  email      text not null,
  created_at timestamptz not null default now(),
  primary key (account_id, email)
);
alter table public.crm_email_optouts enable row level security;
revoke all on public.crm_email_optouts from anon, authenticated;

create table if not exists public.crm_outreach (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null,
  directory_id uuid references public.crm_directory(id) on delete set null,
  company_name text not null,
  campaign     text not null default '',
  to_email     text not null,
  email_source text not null check (email_source in ('agreed', 'published')),
  subject      text not null,
  body         text not null,
  status       text not null default 'draft' check (status in
    ('draft', 'approved', 'sending', 'sent', 'failed', 'interested', 'not_interested', 'unsubscribed')),
  error        text,
  token        uuid not null default gen_random_uuid() unique,
  lead_id      uuid,
  approved_by  uuid,
  approved_at  timestamptz,
  sent_at      timestamptz,
  created_by   uuid,
  created_at   timestamptz not null default now()
);
-- One email per address, so nobody is written to twice by two campaigns.
create unique index if not exists crm_outreach_once on public.crm_outreach (account_id, to_email);
create index if not exists crm_outreach_directory on public.crm_outreach (directory_id);
alter table public.crm_outreach enable row level security;
revoke all on public.crm_outreach from anon, authenticated;
-- The unsubscribe token is left out of what the browser can read.
grant select (id, account_id, directory_id, company_name, campaign, to_email, email_source, subject, body, status, error,
              lead_id, approved_at, sent_at, created_at) on public.crm_outreach to authenticated;
drop policy if exists crm_outreach_read on public.crm_outreach;
create policy crm_outreach_read on public.crm_outreach for select to authenticated
  using (account_id = (select crm_current_account_id()));

-- Each user's campaigns, so a page refresh does not lose them.
create table if not exists public.crm_finder_plans (
  user_id    uuid primary key default auth.uid(),
  data       jsonb not null check (pg_column_size(data) < 60000),
  updated_at timestamptz not null default now()
);
alter table public.crm_finder_plans enable row level security;
revoke all on public.crm_finder_plans from anon, authenticated;
grant select, insert, update, delete on public.crm_finder_plans to authenticated;
drop policy if exists crm_finder_plans_own on public.crm_finder_plans;
create policy crm_finder_plans_own on public.crm_finder_plans for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Mailbox -----------------------------------------------------------------------
create or replace function public.crm_mailbox_get()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
      'from_name', m.from_name, 'from_email', m.from_email, 'host', m.host, 'username', m.username,
      'address', m.address, 'daily_limit', m.daily_limit,
      'used_today', (select count(*) from crm_outreach o where o.account_id = m.account_id
                      and o.approved_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'))
    from crm_mailboxes m where m.account_id = crm_current_account_id();
$$;

create or replace function public.crm_mailbox_save(
  p_from_name text, p_from_email text, p_host text, p_username text, p_password text, p_address text, p_daily_limit int)
returns void language plpgsql security definer set search_path = public as $$
declare v_acct uuid := crm_current_account_id(); v_old crm_mailboxes; v_secret uuid;
        v_host text := lower(btrim(p_host)); v_user text := btrim(p_username); v_email text := lower(btrim(p_from_email));
begin
  if v_acct is null or not crm_is_admin() then raise exception 'Only an admin can connect a mailbox'; end if;
  if coalesce(btrim(p_from_name), '') = '' or coalesce(v_user, '') = '' or coalesce(btrim(p_address), '') = '' then
    raise exception 'Fill in the sender name, username and postal address';
  end if;
  if p_from_name ~ '[\r\n]' or v_email !~ '^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$' then raise exception 'Check the sender name and email'; end if;
  if v_host !~ '^[a-z0-9-]+(\.[a-z0-9-]+)+$' then raise exception 'Check the mail server name, such as smtp.gmail.com'; end if;
  if p_daily_limit not between 1 and 100 then raise exception 'The daily limit must be between 1 and 100'; end if;

  select * into v_old from crm_mailboxes where account_id = v_acct for update;
  v_secret := v_old.secret_id;
  if coalesce(p_password, '') = '' then
    -- A saved password is never sent to a different server or user.
    if v_old.account_id is null or v_old.host <> v_host or v_old.username <> v_user then
      raise exception 'Enter the mailbox password';
    end if;
  elsif v_secret is null then
    v_secret := vault.create_secret(p_password, 'crm_mailbox_' || v_acct);
  else
    perform vault.update_secret(v_secret, p_password);
  end if;

  insert into crm_mailboxes as m (account_id, from_name, from_email, host, username, secret_id, address, daily_limit, updated_by)
  values (v_acct, left(btrim(p_from_name), 100), v_email, v_host, v_user, v_secret, left(btrim(p_address), 300), p_daily_limit, auth.uid())
  on conflict (account_id) do update set from_name = excluded.from_name, from_email = excluded.from_email, host = excluded.host,
    username = excluded.username, address = excluded.address, daily_limit = excluded.daily_limit,
    updated_by = excluded.updated_by, updated_at = now();
end $$;

create or replace function public.crm_mailbox_remove()
returns void language plpgsql security definer set search_path = public as $$
declare v_secret uuid;
begin
  if not crm_is_admin() then raise exception 'Only an admin can remove the mailbox'; end if;
  delete from crm_mailboxes where account_id = crm_current_account_id() returning secret_id into v_secret;
  delete from vault.secrets where id = v_secret;
end $$;

-- Emails ------------------------------------------------------------------------
-- p_rows: [{directory_id, email (only if the company has none on file), subject, body}]
create or replace function public.crm_outreach_draft(p_campaign text, p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_acct uuid := crm_current_account_id(); v_ins int;
begin
  if v_acct is null then raise exception 'No CRM company for this user'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 100 then raise exception 'At most 100 emails at a time'; end if;
  insert into crm_outreach (account_id, directory_id, company_name, campaign, to_email, email_source, subject, body, created_by)
  select v_acct, d.id, d.name, left(coalesce(p_campaign, ''), 60), e.email,
         case when d.email is not null then 'agreed' else 'published' end,
         left(regexp_replace(btrim(r.subject), '[\r\n]+', ' ', 'g'), 200), left(btrim(r.body), 5000), auth.uid()
    from jsonb_to_recordset(p_rows) r(directory_id uuid, email text, subject text, body text)
    join crm_directory d on d.id = r.directory_id and d.account_id = v_acct and d.opted_out_at is null
   cross join lateral (select lower(btrim(coalesce(d.email, r.email))) as email) e
   where e.email ~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$'
     and btrim(coalesce(r.subject, '')) <> '' and btrim(coalesce(r.body, '')) <> ''
     and not exists (select 1 from crm_email_optouts x where x.account_id = v_acct and x.email = e.email)
  on conflict (account_id, to_email) do nothing;
  get diagnostics v_ins = row_count;
  return jsonb_build_object('created', v_ins, 'skipped', jsonb_array_length(p_rows) - v_ins);
end $$;

create or replace function public.crm_outreach_edit(p_id uuid, p_subject text, p_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if btrim(coalesce(p_subject, '')) = '' or btrim(coalesce(p_body, '')) = '' then raise exception 'The email needs a subject and a message'; end if;
  update crm_outreach set subject = left(regexp_replace(btrim(p_subject), '[\r\n]+', ' ', 'g'), 200), body = left(btrim(p_body), 5000)
   where id = p_id and account_id = crm_current_account_id() and status in ('draft', 'failed');
  if not found then raise exception 'Only an email that was not sent can be changed'; end if;
end $$;

create or replace function public.crm_outreach_discard(p_ids uuid[])
returns void language sql security definer set search_path = public as $$
  delete from crm_outreach where id = any(p_ids) and account_id = crm_current_account_id() and status in ('draft', 'failed');
$$;

-- The user's approval. Counts against the daily limit; returns the ids that may be sent.
create or replace function public.crm_outreach_approve(p_ids uuid[])
returns setof uuid language plpgsql security definer set search_path = public as $$
declare v_acct uuid := crm_current_account_id(); v_limit int; v_used int; v_want int;
begin
  select daily_limit into v_limit from crm_mailboxes where account_id = v_acct for update;
  if v_limit is null then raise exception 'Connect a mailbox first'; end if;
  if cardinality(p_ids) > 10 then raise exception 'At most 10 emails at a time'; end if;
  select count(*) into v_used from crm_outreach where account_id = v_acct
     and approved_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  select count(*) into v_want from crm_outreach where account_id = v_acct and id = any(p_ids) and status in ('draft', 'failed');
  if v_used + v_want > v_limit then
    raise exception 'Daily limit reached: % of % emails used today', v_used, v_limit;
  end if;
  return query
    update crm_outreach o set status = 'approved', approved_by = auth.uid(), approved_at = now(), error = null
     where o.account_id = v_acct and o.id = any(p_ids) and o.status in ('draft', 'failed')
       and not exists (select 1 from crm_email_optouts x where x.account_id = v_acct and x.email = o.to_email)
    returning o.id;
end $$;

-- Server function only: hands over the approved emails once, with the mailbox password.
create or replace function public.crm_outreach_claim(p_ids uuid[])
returns table (id uuid, to_email text, subject text, body text, token uuid,
               from_name text, from_email text, host text, username text, password text, address text)
language sql security definer set search_path = public as $$
  with c as (
    update crm_outreach o set status = 'sending' where o.id = any(p_ids) and o.status = 'approved'
    returning o.id, o.account_id, o.to_email, o.subject, o.body, o.token
  )
  select c.id, c.to_email, c.subject, c.body, c.token, m.from_name, m.from_email, m.host, m.username, s.decrypted_secret, m.address
    from c join crm_mailboxes m on m.account_id = c.account_id join vault.decrypted_secrets s on s.id = m.secret_id;
$$;

create or replace function public.crm_outreach_done(p_id uuid, p_error text)
returns void language sql security definer set search_path = public as $$
  update crm_outreach set status = case when p_error is null then 'sent' else 'failed' end,
         sent_at = case when p_error is null then now() end, error = left(p_error, 300)
   where id = p_id and status = 'sending';
$$;

-- What the company answered. "Interested" makes the lead.
create or replace function public.crm_outreach_answer(p_id uuid, p_answer text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_acct uuid := crm_current_account_id(); o crm_outreach; d crm_directory; v_lead uuid;
begin
  if p_answer not in ('interested', 'not_interested', 'unsubscribed') then raise exception 'Unknown answer'; end if;
  select * into o from crm_outreach where id = p_id and account_id = v_acct
     and status in ('sent', 'interested', 'not_interested') for update;
  if o.id is null then raise exception 'This email was not sent, or the company unsubscribed'; end if;
  v_lead := o.lead_id;
  if p_answer = 'interested' and v_lead is null then
    select * into d from crm_directory where id = o.directory_id;
    insert into crm_leads (account_id, owner_id, external_id, last_name, company_name, city, email, phone, website, source, status, notes)
    values (v_acct, auth.uid(), 'company:' || coalesce(o.directory_id, o.id), coalesce(d.contact_name, o.company_name), o.company_name, d.city, o.to_email,
            d.phone, nullif(d.website, ''), 'Lead Finder', 'new', 'Replied with interest. Campaign: ' || o.campaign || E'\nEmail sent: ' || o.subject)
    on conflict (account_id, external_id) where external_id is not null do nothing
    returning id into v_lead;
    if v_lead is null then
      select id into v_lead from crm_leads where account_id = v_acct and external_id = 'company:' || coalesce(o.directory_id, o.id);
    end if;
  end if;
  if p_answer = 'unsubscribed' then
    insert into crm_email_optouts (account_id, email) values (v_acct, o.to_email) on conflict do nothing;
    update crm_directory set opted_out_at = coalesce(opted_out_at, now()) where id = o.directory_id;
  end if;
  update crm_outreach set status = p_answer, lead_id = v_lead where id = o.id;
  return v_lead;
end $$;

-- Public: the unsubscribe page. The token in the link is the only key. Says nothing about whether it matched.
create or replace function public.crm_unsubscribe(p_token uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o crm_outreach;
begin
  select * into o from crm_outreach where token = p_token;
  if o.id is null then return; end if;
  insert into crm_email_optouts (account_id, email) values (o.account_id, o.to_email) on conflict do nothing;
  update crm_directory set opted_out_at = coalesce(opted_out_at, now()) where id = o.directory_id;
  update crm_outreach set status = 'unsubscribed' where id = o.id and status <> 'interested';
end $$;

revoke execute on function public.crm_mailbox_get(), public.crm_mailbox_remove(),
  public.crm_mailbox_save(text, text, text, text, text, text, int), public.crm_outreach_draft(text, jsonb),
  public.crm_outreach_edit(uuid, text, text), public.crm_outreach_discard(uuid[]), public.crm_outreach_approve(uuid[]),
  public.crm_outreach_answer(uuid, text), public.crm_unsubscribe(uuid) from public, anon;
revoke execute on function public.crm_outreach_claim(uuid[]), public.crm_outreach_done(uuid, text) from public, anon, authenticated;
grant execute on function public.crm_mailbox_get(), public.crm_mailbox_remove(),
  public.crm_mailbox_save(text, text, text, text, text, text, int), public.crm_outreach_draft(text, jsonb),
  public.crm_outreach_edit(uuid, text, text), public.crm_outreach_discard(uuid[]), public.crm_outreach_approve(uuid[]),
  public.crm_outreach_answer(uuid, text) to authenticated;
grant execute on function public.crm_unsubscribe(uuid) to anon, authenticated;
grant execute on function public.crm_outreach_claim(uuid[]), public.crm_outreach_done(uuid, text) to service_role;

notify pgrst, 'reload schema';
