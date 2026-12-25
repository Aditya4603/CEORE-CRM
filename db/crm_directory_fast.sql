-- Company database: keep search and filters quick with lakhs of companies.
--  * the filter lists jump through an index instead of reading every company
--  * the search ranks by how many keywords match and where, without scoring every hit
-- Same inputs, same result shape. Run after crm_directory_shared.sql.
create index if not exists crm_directory_industry on public.crm_directory (industry);
create index if not exists crm_directory_state on public.crm_directory (state);

create or replace function public.crm_directory_options()
returns jsonb language sql stable security definer set search_path = public as $$
  with recursive i as (
    (select industry as v from crm_directory where industry is not null order by industry limit 1)
    union all
    select (select d.industry from crm_directory d where d.industry > i.v order by d.industry limit 1) from i where i.v is not null
  ), s as (
    (select state as v from crm_directory where state is not null order by state limit 1)
    union all
    select (select d.state from crm_directory d where d.state > s.v order by d.state limit 1) from s where s.v is not null
  )
  select jsonb_build_object(
    'total', (select count(*) from (select 1 from crm_directory limit 1) x),  -- the page only asks whether it is empty
    'can_import', exists (select 1 from crm_directory_owners where user_id = auth.uid()),
    'industries', coalesce((select jsonb_agg(v order by v) from i where v is not null), '[]'),
    'states', coalesce((select jsonb_agg(v order by v) from s where v is not null), '[]'))
   where crm_current_account_id() is not null;
$$;

-- One combined search, so the index answers it in a single pass.
create or replace function public.crm_directory_count(p_keywords text[])
returns bigint language sql stable security definer set search_path = public as $$
  select count(*) from crm_directory d
   where d.opted_out_at is null and crm_current_account_id() is not null
     and d.search @@ (select string_agg('(' || q::text || ')', ' | ')::tsquery
                        from (select phraseto_tsquery('english', x) as q from unnest(p_keywords[1:20]) x) s where numnode(q) > 0);
$$;

create or replace function public.crm_directory_search(
  p_keywords text[], p_city text default null, p_limit int default 10, p_industry text default null,
  p_business_type text default null, p_state text default null, p_employees text default null, p_turnover text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_acct uuid := crm_current_account_id(); v_left int; v_out jsonb;
begin
  if v_acct is null then raise exception 'No CRM company for this user'; end if;
  perform pg_advisory_xact_lock(hashtextextended('crm_directory_views' || v_acct, 0));
  v_left := crm_directory_left();
  with k as materialized (
    select w, phraseto_tsquery('english', w) as q
      from (select distinct lower(btrim(x)) as w from unnest(p_keywords[1:20]) x) s
     where numnode(phraseto_tsquery('english', w)) > 0
  ), found as (
    select d.id, k.w from k join crm_directory d on d.search @@ k.q
     where d.opted_out_at is null
       and (nullif(btrim(p_city), '') is null or lower(d.city) = lower(btrim(p_city)))
       and (p_industry is null or d.industry = p_industry)
       and (p_business_type is null or d.business_type = p_business_type)
       and (p_state is null or d.state = p_state)
       and (p_employees is null or d.employees = p_employees)
       and (p_turnover is null or d.turnover = p_turnover)
  ), hits as materialized (
    select id, count(*) as words from found group by id
  ), top as materialized (  -- only the companies with the most keywords are scored
    select id, words from hits order by words desc, id limit 1000
  ), scored as (
    select t.id, d.name, t.words, m.matched, m.rank
      from top t join crm_directory d on d.id = t.id
     cross join lateral (select array_agg(k.w order by k.w) as matched, sum(ts_rank(d.search, k.q)) as rank from k where d.search @@ k.q) m
  ), best as (
    select id, matched, row_number() over (order by words desc, rank desc, name) as n
      from scored order by n limit least(greatest(coalesce(p_limit, 10), 1), 50)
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
