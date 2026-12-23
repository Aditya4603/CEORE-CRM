-- Company database, protected: one list owned by CEORE that every CRM company can search
-- but nobody can read or download.
--  * only the logins in crm_directory_owners can add companies
--  * the browser never gets a website, email, phone or contact name, only "email available"
--  * each CRM company can open 50 new companies a day; crm_directory_views is the log
--  * the address is used on the server when an email is sent, and shown once a company is interested
-- Run after crm_outreach_google.sql.
create table if not exists public.crm_directory_owners (user_id uuid primary key);
alter table public.crm_directory_owners enable row level security;  -- no policies: functions only
revoke all on public.crm_directory_owners from anon, authenticated;

create table if not exists public.crm_directory_views (
  account_id   uuid not null,
  directory_id uuid not null references public.crm_directory(id) on delete cascade,
  user_id      uuid,
  created_at   timestamptz not null default now(),
  primary key (account_id, directory_id)
);
create index if not exists crm_directory_views_day on public.crm_directory_views (account_id, created_at);
create index if not exists crm_directory_views_directory on public.crm_directory_views (directory_id);
alter table public.crm_directory_views enable row level security;
revoke all on public.crm_directory_views from anon, authenticated;

drop policy if exists crm_directory_read on public.crm_directory;
drop policy if exists crm_directory_delete on public.crm_directory;
revoke all on public.crm_directory from anon, authenticated;

-- The address a company publishes on its own website, found by crm-lead-finder and kept for everyone.
alter table public.crm_directory
  add column if not exists published_email text,
  add column if not exists published_phone text,
  add column if not exists published_checked_at timestamptz;

create unique index if not exists crm_directory_once on public.crm_directory (lower(name), lower(website));
drop index if exists public.crm_directory_unique;

-- Import: CEORE only, and one row per company in the shared list.
do $$
declare d text := pg_get_functiondef('crm_directory_import(jsonb)'::regprocedure);
        a text := 'if v_acct is null or not crm_is_admin() then raise exception ''Only an admin can import companies'';';
        b text := 'on conflict (account_id, lower(name), lower(website))';
begin
  if position('crm_directory_owners' in d) > 0 then return; end if;
  if position(a in d) = 0 or position(b in d) = 0 then raise exception 'crm_directory_import has changed'; end if;
  d := replace(d, a, 'if v_acct is null or not exists (select 1 from crm_directory_owners where user_id = auth.uid()) then raise exception ''Only CEORE can add companies'';');
  execute replace(d, b, 'on conflict (lower(name), lower(website))');
end $$;

create or replace function public.crm_directory_left()
returns int language sql stable security definer set search_path = public as $$
  select greatest(50 - count(*), 0)::int from crm_directory_views
   where account_id = crm_current_account_id()
     and created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
$$;

-- The best matches for any keyword and every filter. Companies opened before are free;
-- new ones count towards the day. `total` counts all matches.
drop function if exists public.crm_directory_search(text[], text, int, text, text, text, text, text);
create function public.crm_directory_search(
  p_keywords text[], p_city text default null, p_limit int default 10, p_industry text default null,
  p_business_type text default null, p_state text default null, p_employees text default null, p_turnover text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_acct uuid := crm_current_account_id(); v_left int; v_out jsonb;
begin
  if v_acct is null then raise exception 'No CRM company for this user'; end if;
  perform pg_advisory_xact_lock(hashtextextended('crm_directory_views' || v_acct, 0));
  v_left := crm_directory_left();
  with k as (
    select w, phraseto_tsquery('english', w) as q
      from (select distinct lower(btrim(x)) as w from unnest(p_keywords[1:20]) x) s
     where numnode(phraseto_tsquery('english', w)) > 0
  ), hits as (
    select d.id, d.name, array_agg(k.w order by k.w) as matched, sum(ts_rank(d.search, k.q)) as rank
      from crm_directory d join k on d.search @@ k.q
     where d.opted_out_at is null
       and (nullif(btrim(p_city), '') is null or lower(d.city) = lower(btrim(p_city)))
       and (p_industry is null or d.industry = p_industry)
       and (p_business_type is null or d.business_type = p_business_type)
       and (p_state is null or d.state = p_state)
       and (p_employees is null or d.employees = p_employees)
       and (p_turnover is null or d.turnover = p_turnover)
     group by d.id, d.name
  ), best as (
    select h.id, h.matched, row_number() over (order by cardinality(h.matched) desc, h.rank desc, h.name) as n
      from hits h order by n limit least(greatest(coalesce(p_limit, 10), 1), 50)
  ), counted as (
    select b.*, v.directory_id is not null as seen,
           count(*) filter (where v.directory_id is null) over (order by b.n) as new_n
      from best b left join crm_directory_views v on v.account_id = v_acct and v.directory_id = b.id
  ), shown as (
    select * from counted where seen or new_n <= v_left
  ), logged as (
    insert into crm_directory_views (account_id, directory_id, user_id)
    select v_acct, s.id, auth.uid() from shown s where not s.seen returning 1
  )
  select jsonb_build_object(
      'total', (select count(*) from hits),
      'left', v_left - (select count(*) from logged),
      'rows', coalesce((select jsonb_agg(jsonb_build_object(
          'id', d.id, 'name', d.name, 'industry', d.industry, 'business_type', d.business_type, 'products', d.products,
          'city', d.city, 'state', d.state, 'employees', d.employees, 'turnover', d.turnover, 'description', d.description,
          'email', case when d.email is not null then 'agreed' when d.published_email is not null then 'published'
                        when d.website <> '' and d.published_checked_at is null then 'unknown' else 'none' end,
          'matched', s.matched,
          'known', exists (select 1 from crm_outreach o where o.account_id = v_acct and o.directory_id = d.id)
                   or exists (select 1 from crm_leads l where l.account_id = v_acct and l.external_id = 'company:' || d.id)
        ) order by s.n) from shown s join crm_directory d on d.id = s.id), '[]'))
    into v_out;
  return v_out;
end $$;

-- Only a number, for the campaign list. Does not count towards the day.
create or replace function public.crm_directory_count(p_keywords text[])
returns bigint language sql stable security definer set search_path = public as $$
  select count(*) from crm_directory d where d.opted_out_at is null and crm_current_account_id() is not null and exists (
    select 1 from unnest(p_keywords[1:20]) x where d.search @@ phraseto_tsquery('english', x));
$$;

drop function if exists public.crm_directory_options();
create function public.crm_directory_options()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'total', count(*),
    'can_import', exists (select 1 from crm_directory_owners where user_id = auth.uid()),
    'industries', coalesce(jsonb_agg(distinct industry) filter (where industry is not null), '[]'),
    'states', coalesce(jsonb_agg(distinct state) filter (where state is not null), '[]'))
    from crm_directory where crm_current_account_id() is not null;
$$;

-- Server function only: the website to read, for a company this CRM company has opened.
create or replace function public.crm_directory_lookup(p_account uuid, p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', d.name, 'website', d.website, 'found', coalesce(d.email, d.published_email) is not null,
                            'checked', d.published_checked_at is not null)
    from crm_directory d join crm_directory_views v on v.directory_id = d.id and v.account_id = p_account
   where d.id = p_id and d.opted_out_at is null;
$$;
create or replace function public.crm_directory_published(p_id uuid, p_email text, p_phone text)
returns void language sql security definer set search_path = public as $$
  update crm_directory set published_email = nullif(lower(btrim(p_email)), ''), published_phone = nullif(btrim(p_phone), ''),
         published_checked_at = now() where id = p_id;
$$;

-- Drafts: the address comes from the database, never from the browser, and only for opened companies.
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
    from jsonb_to_recordset(p_rows) r(directory_id uuid, subject text, body text)
    join crm_directory d on d.id = r.directory_id and d.opted_out_at is null
    join crm_directory_views v on v.directory_id = d.id and v.account_id = v_acct
   cross join lateral (select lower(btrim(coalesce(d.email, d.published_email))) as email) e
   where e.email ~ '^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$'
     and btrim(coalesce(r.subject, '')) <> '' and btrim(coalesce(r.body, '')) <> ''
     and not exists (select 1 from crm_email_optouts x where x.account_id = v_acct and x.email = e.email)
  on conflict (account_id, to_email) do nothing;
  get diagnostics v_ins = row_count;
  return jsonb_build_object('created', v_ins, 'skipped', jsonb_array_length(p_rows) - v_ins);
end $$;

-- The browser no longer sees who an email goes to.
revoke all on public.crm_outreach from anon, authenticated;
revoke select (to_email) on public.crm_outreach from authenticated;
grant select (id, account_id, directory_id, company_name, campaign, email_source, subject, body, status, error,
              lead_id, approved_at, sent_at, created_at) on public.crm_outreach to authenticated;

-- "Interested" makes the lead with the contact details: also use the published phone.
do $$
declare d text := pg_get_functiondef('crm_outreach_answer(uuid, text)'::regprocedure);
begin
  if position('published_phone' in d) > 0 then return; end if;
  if position('d.phone, nullif' in d) = 0 then raise exception 'crm_outreach_answer has changed'; end if;
  execute replace(d, 'd.phone, nullif', 'coalesce(d.phone, d.published_phone), nullif');
end $$;

revoke execute on function public.crm_directory_left(), public.crm_directory_lookup(uuid, uuid),
  public.crm_directory_published(uuid, text, text) from public, anon, authenticated;
grant execute on function public.crm_directory_lookup(uuid, uuid), public.crm_directory_published(uuid, text, text) to service_role;
revoke execute on function public.crm_directory_search(text[], text, int, text, text, text, text, text),
  public.crm_directory_count(text[]), public.crm_directory_options() from public, anon;
grant execute on function public.crm_directory_search(text[], text, int, text, text, text, text, text),
  public.crm_directory_count(text[]), public.crm_directory_options() to authenticated;

notify pgrst, 'reload schema';
