-- Find leads, emails: connect the mailbox once with Google instead of SMTP details.
-- Run after crm_outreach.sql. For a Google mailbox the Vault secret is Google's refresh
-- token (permission to send only), and host is empty.
alter table public.crm_mailboxes add column if not exists provider text not null default 'smtp'
  check (provider in ('smtp', 'google'));

create or replace function public.crm_mailbox_get()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('provider', m.provider,
      'from_name', m.from_name, 'from_email', m.from_email, 'host', m.host, 'username', m.username,
      'address', m.address, 'daily_limit', m.daily_limit,
      'used_today', (select count(*) from crm_outreach o where o.account_id = m.account_id
                      and o.approved_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'))
    from crm_mailboxes m where m.account_id = crm_current_account_id();
$$;

-- Server function only: it has checked that the user is an admin and that Google gave the permission.
-- The sender name and address are asked for afterwards; nothing can be sent before that.
create or replace function public.crm_mailbox_google(p_account uuid, p_email text, p_token text)
returns void language plpgsql security definer set search_path = public as $$
declare v_secret uuid; v_email text := lower(btrim(p_email));
begin
  if p_account is null or coalesce(v_email, '') = '' or coalesce(p_token, '') = '' then raise exception 'Google did not give the details needed'; end if;
  select secret_id into v_secret from crm_mailboxes where account_id = p_account for update;
  if v_secret is null then
    v_secret := vault.create_secret(p_token, 'crm_mailbox_' || p_account);
  else
    perform vault.update_secret(v_secret, p_token);
  end if;
  insert into crm_mailboxes (account_id, provider, from_name, from_email, host, username, secret_id, address)
  values (p_account, 'google', '', v_email, '', v_email, v_secret, '')
  on conflict (account_id) do update set provider = 'google', from_email = excluded.from_email, host = '',
    username = excluded.username, updated_at = now();
end $$;

create or replace function public.crm_mailbox_details(p_from_name text, p_address text, p_daily_limit int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not crm_is_admin() then raise exception 'Only an admin can change the mailbox'; end if;
  if coalesce(btrim(p_from_name), '') = '' or coalesce(btrim(p_address), '') = '' then raise exception 'Fill in the sender name and postal address'; end if;
  if p_from_name ~ '[\r\n]' then raise exception 'Check the sender name'; end if;
  if p_daily_limit is null or p_daily_limit not between 1 and 100 then raise exception 'The daily limit must be between 1 and 100'; end if;
  update crm_mailboxes set from_name = left(btrim(p_from_name), 100), address = left(btrim(p_address), 300),
         daily_limit = p_daily_limit, updated_by = auth.uid(), updated_at = now()
   where account_id = crm_current_account_id();
  if not found then raise exception 'Connect a mailbox first'; end if;
end $$;

-- As before, plus: saving SMTP details switches a Google mailbox to SMTP.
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
    if v_old.account_id is null or v_old.provider <> 'smtp' or v_old.host <> v_host or v_old.username <> v_user then
      raise exception 'Enter the mailbox password';
    end if;
  elsif v_secret is null then
    v_secret := vault.create_secret(p_password, 'crm_mailbox_' || v_acct);
  else
    perform vault.update_secret(v_secret, p_password);
  end if;

  insert into crm_mailboxes as m (account_id, provider, from_name, from_email, host, username, secret_id, address, daily_limit, updated_by)
  values (v_acct, 'smtp', left(btrim(p_from_name), 100), v_email, v_host, v_user, v_secret, left(btrim(p_address), 300), p_daily_limit, auth.uid())
  on conflict (account_id) do update set provider = 'smtp', from_name = excluded.from_name, from_email = excluded.from_email, host = excluded.host,
    username = excluded.username, address = excluded.address, daily_limit = excluded.daily_limit,
    updated_by = excluded.updated_by, updated_at = now();
end $$;

-- As before, plus: the sender name and address must be filled in.
create or replace function public.crm_outreach_approve(p_ids uuid[])
returns setof uuid language plpgsql security definer set search_path = public as $$
declare v_acct uuid := crm_current_account_id(); v_box crm_mailboxes; v_used int; v_want int;
begin
  select * into v_box from crm_mailboxes where account_id = v_acct for update;
  if v_box.account_id is null then raise exception 'Connect a mailbox first'; end if;
  if v_box.from_name = '' or v_box.address = '' then raise exception 'Add your sender name and postal address first'; end if;
  if cardinality(p_ids) > 10 then raise exception 'At most 10 emails at a time'; end if;
  select count(*) into v_used from crm_outreach where account_id = v_acct
     and approved_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
  select count(*) into v_want from crm_outreach where account_id = v_acct and id = any(p_ids) and status in ('draft', 'failed');
  if v_used + v_want > v_box.daily_limit then
    raise exception 'Daily limit reached: % of % emails used today', v_used, v_box.daily_limit;
  end if;
  return query
    update crm_outreach o set status = 'approved', approved_by = auth.uid(), approved_at = now(), error = null
     where o.account_id = v_acct and o.id = any(p_ids) and o.status in ('draft', 'failed')
       and not exists (select 1 from crm_email_optouts x where x.account_id = v_acct and x.email = o.to_email)
    returning o.id;
end $$;

-- As before, plus the provider. Dropped first because its columns change.
drop function if exists public.crm_outreach_claim(uuid[]);
create function public.crm_outreach_claim(p_ids uuid[])
returns table (id uuid, to_email text, subject text, body text, token uuid,
               from_name text, from_email text, host text, username text, password text, address text, provider text)
language sql security definer set search_path = public as $$
  with c as (
    update crm_outreach o set status = 'sending' where o.id = any(p_ids) and o.status = 'approved'
    returning o.id, o.account_id, o.to_email, o.subject, o.body, o.token
  )
  select c.id, c.to_email, c.subject, c.body, c.token, m.from_name, m.from_email, m.host, m.username, s.decrypted_secret, m.address, m.provider
    from c join crm_mailboxes m on m.account_id = c.account_id join vault.decrypted_secrets s on s.id = m.secret_id;
$$;

revoke execute on function public.crm_mailbox_details(text, text, int) from public, anon;
grant execute on function public.crm_mailbox_details(text, text, int) to authenticated;
revoke execute on function public.crm_mailbox_google(uuid, text, text), public.crm_outreach_claim(uuid[]) from public, anon, authenticated;
grant execute on function public.crm_mailbox_google(uuid, text, text), public.crm_outreach_claim(uuid[]) to service_role;

notify pgrst, 'reload schema';
