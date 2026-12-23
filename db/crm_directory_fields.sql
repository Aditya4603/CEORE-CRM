-- Company database: more fields to filter by, and a total count for each search.
-- Run after crm_directory.sql.
alter table public.crm_directory
  add column if not exists business_type text,
  add column if not exists products text,
  add column if not exists state text,
  add column if not exists employees text,
  add column if not exists turnover text;

-- Products are searched too. The column is generated, so it has to be made again.
alter table public.crm_directory drop column if exists search;
alter table public.crm_directory add column search tsvector generated always as (
  setweight(to_tsvector('english'::regconfig, coalesce(industry, '') || ' ' || coalesce(products, '')), 'A') ||
  setweight(to_tsvector('english'::regconfig, name || ' ' || coalesce(business_type, '')), 'B') ||
  setweight(to_tsvector('english'::regconfig, coalesce(description, '')), 'C')) stored;
create index if not exists crm_directory_search on public.crm_directory using gin (search);

-- '1 to 10', '1 - 10' and '1-10' are the same. Null when the value is not on the list.
create or replace function public.crm_directory_pick(p_value text, p_options text[])
returns text language sql immutable set search_path = public as $$
  select o from unnest(p_options) o
   where lower(o) = lower(regexp_replace(btrim(p_value), '\s*(-|–|—|\mto\M)\s*', '-', 'gi')) limit 1;
$$;

-- Admins only. Contact details without consent are dropped; the company is kept.
create or replace function public.crm_directory_import(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_acct uuid := crm_current_account_id(); v_saved int; v_dropped int; v_ignored int;
begin
  if v_acct is null or not crm_is_admin() then raise exception 'Only an admin can import companies'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'p_rows must be a JSON array of at most 500 rows';
  end if;
  with raw as (
    select left(btrim(r.name), 200) as name,
           left(lower(regexp_replace(btrim(coalesce(r.website, '')), '^(https?://)?(www\.)?|/+$', '', 'gi')), 200) as website,
           nullif(left(btrim(r.industry), 200), '') as industry,
           crm_directory_pick(r.business_type, array['Manufacturer','Distributor','Retailer','Service','Exporter']) as business_type,
           nullif(left(btrim(r.products), 1000), '') as products,
           nullif(left(btrim(r.city), 100), '') as city,
           nullif(left(btrim(r.state), 100), '') as state,
           crm_directory_pick(r.employees, array['1-10','11-50','51-200','201-1000','1000+']) as employees,
           crm_directory_pick(r.turnover, array['Under 1 Cr','1-10 Cr','10-100 Cr','100 Cr+']) as turnover,
           (nullif(btrim(r.business_type), '') is not null and crm_directory_pick(r.business_type, array['Manufacturer','Distributor','Retailer','Service','Exporter']) is null)
           or (nullif(btrim(r.employees), '') is not null and crm_directory_pick(r.employees, array['1-10','11-50','51-200','201-1000','1000+']) is null)
           or (nullif(btrim(r.turnover), '') is not null and crm_directory_pick(r.turnover, array['Under 1 Cr','1-10 Cr','10-100 Cr','100 Cr+']) is null) as ignored,
           nullif(left(btrim(r.description), 2000), '') as description,
           nullif(left(btrim(r.contact_name), 120), '') as contact_name,
           nullif(left(lower(btrim(r.email)), 200), '') as email,
           nullif(left(btrim(r.phone), 40), '') as phone,
           nullif(left(btrim(r.consent_source), 300), '') as consent_source,
           r.consent_on
      from jsonb_to_recordset(p_rows) r(name text, website text, industry text, business_type text, products text, city text, state text,
             employees text, turnover text, description text,
             contact_name text, email text, phone text, consent_source text, consent_on date)
     where nullif(btrim(r.name), '') is not null
  ), checked as (
    select *, consent_source is not null and consent_on is not null and consent_on <= current_date as agreed from raw
  ), saved as (
    insert into crm_directory as d (account_id, name, website, industry, business_type, products, city, state, employees, turnover, description,
                                    contact_name, email, phone, consent_source, consent_on)
    select distinct on (lower(name), website) v_acct, name, website, industry, business_type, products, city, state, employees, turnover, description,
           case when agreed then contact_name end, case when agreed then email end, case when agreed then phone end,
           case when agreed then consent_source end, case when agreed then consent_on end
      from checked order by lower(name), website, agreed desc
    on conflict (account_id, lower(name), lower(website)) do update set
      industry       = coalesce(excluded.industry, d.industry),
      business_type  = coalesce(excluded.business_type, d.business_type),
      products       = coalesce(excluded.products, d.products),
      city           = coalesce(excluded.city, d.city),
      state          = coalesce(excluded.state, d.state),
      employees      = coalesce(excluded.employees, d.employees),
      turnover       = coalesce(excluded.turnover, d.turnover),
      description    = coalesce(excluded.description, d.description),
      contact_name   = case when excluded.consent_on is null then d.contact_name   else excluded.contact_name end,
      email          = case when excluded.consent_on is null then d.email          else excluded.email end,
      phone          = case when excluded.consent_on is null then d.phone          else excluded.phone end,
      consent_source = case when excluded.consent_on is null then d.consent_source else excluded.consent_source end,
      consent_on     = case when excluded.consent_on is null then d.consent_on     else excluded.consent_on end
    returning 1
  )
  select (select count(*) from saved),
         (select count(*) from checked where not agreed and coalesce(contact_name, email, phone) is not null),
         (select count(*) from checked where ignored)
    into v_saved, v_dropped, v_ignored;
  return jsonb_build_object('saved', v_saved, 'contacts_dropped', v_dropped, 'values_ignored', v_ignored);
end $$;

-- Companies matching any keyword and every filter, best first. `total` counts all
-- matches, not just the rows returned. RLS limits this to the caller's list.
drop function if exists public.crm_directory_search(text[], text, int);
create or replace function public.crm_directory_search(
  p_keywords text[], p_city text default null, p_limit int default 50, p_industry text default null,
  p_business_type text default null, p_state text default null, p_employees text default null, p_turnover text default null)
returns table (id uuid, name text, website text, industry text, business_type text, products text, city text, state text,
               employees text, turnover text, description text, contact_name text,
               email text, phone text, consent_source text, consent_on date, matched text[], known boolean, total bigint)
language sql stable security invoker set search_path = public as $$
  with k as (
    select w, phraseto_tsquery('english', w) as q
      from (select distinct lower(btrim(x)) as w from unnest(p_keywords[1:20]) x) s
     where numnode(phraseto_tsquery('english', w)) > 0
  ), hits as (
    select d.id, array_agg(k.w order by k.w) as matched, sum(ts_rank(d.search, k.q)) as rank
      from crm_directory d join k on d.search @@ k.q
     where (nullif(btrim(p_city), '') is null or lower(d.city) = lower(btrim(p_city)))
       and (p_industry is null or d.industry = p_industry)
       and (p_business_type is null or d.business_type = p_business_type)
       and (p_state is null or d.state = p_state)
       and (p_employees is null or d.employees = p_employees)
       and (p_turnover is null or d.turnover = p_turnover)
     group by d.id
  )
  select d.id, d.name, d.website, d.industry, d.business_type, d.products, d.city, d.state, d.employees, d.turnover, d.description,
         case when d.opted_out_at is null then d.contact_name end,
         case when d.opted_out_at is null then d.email end,
         case when d.opted_out_at is null then d.phone end,
         case when d.opted_out_at is null then d.consent_source end,
         case when d.opted_out_at is null then d.consent_on end,
         h.matched,
         exists (select 1 from crm_leads l where l.account_id = d.account_id and l.external_id = 'company:' || d.id),
         (select count(*) from hits)
    from hits h join crm_directory d on d.id = h.id
   order by cardinality(h.matched) desc, h.rank desc, d.name
   limit least(greatest(coalesce(p_limit, 50), 1), 100);
$$;

-- The industries and states in the caller's list, for the filter dropdowns.
create or replace function public.crm_directory_options()
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'total', count(*),
    'industries', coalesce(jsonb_agg(distinct industry) filter (where industry is not null), '[]'),
    'states', coalesce(jsonb_agg(distinct state) filter (where state is not null), '[]'))
    from crm_directory;
$$;

revoke execute on function public.crm_directory_pick(text, text[]) from public, anon, authenticated;
revoke execute on function public.crm_directory_import(jsonb) from public, anon;
revoke execute on function public.crm_directory_search(text[], text, int, text, text, text, text, text) from public, anon;
revoke execute on function public.crm_directory_options() from public, anon;
grant execute on function public.crm_directory_import(jsonb) to authenticated;
grant execute on function public.crm_directory_search(text[], text, int, text, text, text, text, text) to authenticated;
grant execute on function public.crm_directory_options() to authenticated;

notify pgrst, 'reload schema';
