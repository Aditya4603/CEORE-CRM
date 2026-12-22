-- Company database for Lead Finder: each CRM company's own list of businesses,
-- searched by the keywords the AI reads from a website.
--  * contact details are stored only with where and when the person agreed
--  * opted-out contacts are never returned, and a new import cannot undo that
-- Run after crm_lead_finder.sql.

create table if not exists public.crm_directory (
  id             uuid primary key default gen_random_uuid(),
  account_id     uuid not null,
  name           text not null check (btrim(name) <> ''),
  website        text not null default '',
  industry       text,
  city           text,
  description    text,
  contact_name   text,
  email          text,
  phone          text,
  consent_source text,
  consent_on     date,
  opted_out_at   timestamptz,
  created_by     uuid default auth.uid(),
  created_at     timestamptz not null default now(),
  search tsvector generated always as (
    setweight(to_tsvector('english'::regconfig, coalesce(industry, '')), 'A') ||
    setweight(to_tsvector('english'::regconfig, name), 'B') ||
    setweight(to_tsvector('english'::regconfig, coalesce(description, '')), 'C')) stored,
  constraint crm_directory_consent check (
    (contact_name is null and email is null and phone is null)
    or (nullif(btrim(consent_source), '') is not null and consent_on is not null))
);
create unique index if not exists crm_directory_unique on public.crm_directory (account_id, lower(name), lower(website));
create index if not exists crm_directory_search on public.crm_directory using gin (search);

alter table public.crm_directory enable row level security;
revoke all on public.crm_directory from anon, authenticated;
grant select, delete on public.crm_directory to authenticated;
drop policy if exists crm_directory_read on public.crm_directory;
create policy crm_directory_read on public.crm_directory for select to authenticated
  using (account_id = (select crm_current_account_id()));
drop policy if exists crm_directory_delete on public.crm_directory;
create policy crm_directory_delete on public.crm_directory for delete to authenticated
  using (account_id = (select crm_current_account_id()) and (select crm_is_admin()));

-- Admins only. Contact details without consent are dropped; the company is kept.
create or replace function public.crm_directory_import(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_acct uuid := crm_current_account_id(); v_saved int; v_dropped int;
begin
  if v_acct is null or not crm_is_admin() then raise exception 'Only an admin can import companies'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'p_rows must be a JSON array of at most 500 rows';
  end if;
  with raw as (
    select left(btrim(r.name), 200) as name,
           left(lower(regexp_replace(btrim(coalesce(r.website, '')), '^(https?://)?(www\.)?|/+$', '', 'gi')), 200) as website,
           nullif(left(btrim(r.industry), 200), '') as industry,
           nullif(left(btrim(r.city), 100), '') as city,
           nullif(left(btrim(r.description), 2000), '') as description,
           nullif(left(btrim(r.contact_name), 120), '') as contact_name,
           nullif(left(lower(btrim(r.email)), 200), '') as email,
           nullif(left(btrim(r.phone), 40), '') as phone,
           nullif(left(btrim(r.consent_source), 300), '') as consent_source,
           r.consent_on
      from jsonb_to_recordset(p_rows) r(name text, website text, industry text, city text, description text,
             contact_name text, email text, phone text, consent_source text, consent_on date)
     where nullif(btrim(r.name), '') is not null
  ), checked as (
    select *, consent_source is not null and consent_on is not null and consent_on <= current_date as agreed from raw
  ), saved as (
    insert into crm_directory as d (account_id, name, website, industry, city, description,
                                    contact_name, email, phone, consent_source, consent_on)
    select distinct on (lower(name), website) v_acct, name, website, industry, city, description,
           case when agreed then contact_name end, case when agreed then email end, case when agreed then phone end,
           case when agreed then consent_source end, case when agreed then consent_on end
      from checked order by lower(name), website, agreed desc
    on conflict (account_id, lower(name), lower(website)) do update set
      industry       = coalesce(excluded.industry, d.industry),
      city           = coalesce(excluded.city, d.city),
      description    = coalesce(excluded.description, d.description),
      contact_name   = case when excluded.consent_on is null then d.contact_name   else excluded.contact_name end,
      email          = case when excluded.consent_on is null then d.email          else excluded.email end,
      phone          = case when excluded.consent_on is null then d.phone          else excluded.phone end,
      consent_source = case when excluded.consent_on is null then d.consent_source else excluded.consent_source end,
      consent_on     = case when excluded.consent_on is null then d.consent_on     else excluded.consent_on end
    returning 1
  )
  select (select count(*) from saved),
         (select count(*) from checked where not agreed and coalesce(contact_name, email, phone) is not null)
    into v_saved, v_dropped;
  return jsonb_build_object('saved', v_saved, 'contacts_dropped', v_dropped);
end $$;

-- Companies matching any keyword, best first. RLS limits this to the caller's list.
create or replace function public.crm_directory_search(p_keywords text[], p_city text default null, p_limit int default 50)
returns table (id uuid, name text, website text, industry text, city text, description text, contact_name text,
               email text, phone text, consent_source text, consent_on date, matched text[], known boolean)
language sql stable security invoker set search_path = public as $$
  with k as (
    select w, phraseto_tsquery('english', w) as q
      from (select distinct lower(btrim(x)) as w from unnest(p_keywords[1:20]) x) s
     where numnode(phraseto_tsquery('english', w)) > 0
  ), hits as (
    select d.id, array_agg(k.w order by k.w) as matched, sum(ts_rank(d.search, k.q)) as rank
      from crm_directory d join k on d.search @@ k.q
     where nullif(btrim(p_city), '') is null or lower(d.city) = lower(btrim(p_city))
     group by d.id
  )
  select d.id, d.name, d.website, d.industry, d.city, d.description,
         case when d.opted_out_at is null then d.contact_name end,
         case when d.opted_out_at is null then d.email end,
         case when d.opted_out_at is null then d.phone end,
         case when d.opted_out_at is null then d.consent_source end,
         case when d.opted_out_at is null then d.consent_on end,
         h.matched,
         exists (select 1 from crm_leads l where l.account_id = d.account_id and l.external_id = 'company:' || d.id)
    from hits h join crm_directory d on d.id = h.id
   order by cardinality(h.matched) desc, h.rank desc, d.name
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

-- Let Lead Finder save these companies too (external_id = 'company:<id>').
do $$
declare d text := pg_get_functiondef('crm_lead_finder_save(jsonb)'::regprocedure);
begin
  if position('company:%' in d) = 0 then
    if position('r.external_id like ''linkedin:%''' in d) = 0 then raise exception 'crm_lead_finder_save has changed'; end if;
    execute replace(d, 'r.external_id like ''linkedin:%''', '(r.external_id like ''linkedin:%'' or r.external_id like ''company:%'')');
  end if;
end $$;

revoke execute on function public.crm_directory_import(jsonb) from public, anon;
revoke execute on function public.crm_directory_search(text[], text, int) from public, anon;
grant execute on function public.crm_directory_import(jsonb) to authenticated;
grant execute on function public.crm_directory_search(text[], text, int) to authenticated;

notify pgrst, 'reload schema';
