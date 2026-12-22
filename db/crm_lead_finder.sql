-- Lead Finder: finds people from public search results (edge function
-- crm-lead-finder) and saves the picked ones as leads.
--  * crm_leads.linkedin_url + built-in field (also in import, webhook, web forms)
--  * a daily limit per company: all companies share one paid search key
--  * save without duplicates (external_id = 'linkedin:<profile>')
-- Patches functions from crm_import_leads, crm_lead_webhook, crm_web_forms and
-- crm_lead_utm, so run it after those.
-- Applied live as migration "crm_lead_finder".

alter table public.crm_leads add column if not exists linkedin_url text;

create function pg_temp.patch(fn regprocedure, pairs text[]) returns void language plpgsql as $p$
declare d text := pg_get_functiondef(fn); i int;
begin
  for i in 1 .. array_length(pairs, 1) loop
    if (length(d) - length(replace(d, pairs[i][1], ''))) / length(pairs[i][1]) <> 1 then
      raise exception '%: expected exactly one match for: %', fn, pairs[i][1];
    end if;
    d := replace(d, pairs[i][1], pairs[i][2]);
  end loop;
  execute d;
end $p$;

-- New companies
select pg_temp.patch('crm_seed_account(uuid)', array[[
  $a$    ('leads','next_follow_up_at', 'Next Follow-up'$a$,
  $a$    ('leads','linkedin_url',    'LinkedIn',         'url',      false, false, 'Lead Information', 1, 98, '[]'),
    ('leads','next_follow_up_at', 'Next Follow-up'$a$]]);

-- Existing companies
select set_config('crm.seeding', 'on', true);
insert into public.crm_fields (account_id, module_id, api_name, label, field_type, is_system, section, col, position)
select m.account_id, m.id, 'linkedin_url', 'LinkedIn', 'url', true, 'Lead Information', 1, 98
  from public.crm_modules m
 where m.api_name = 'leads'
on conflict (module_id, api_name) do nothing;
select set_config('crm.seeding', 'off', true);

select pg_temp.patch('crm_import_leads(jsonb)', array[
  ['country, notes, custom_fields, created_at', 'country, notes, linkedin_url, custom_fields, created_at'],
  ['country, notes, coalesce(custom_fields', 'country, notes, linkedin_url, coalesce(custom_fields'],
  ['coalesce(excluded.notes, t.notes),', 'coalesce(excluded.notes, t.notes),
      linkedin_url    = coalesce(excluded.linkedin_url, t.linkedin_url),']]);

select pg_temp.patch('crm_webhook_create_lead(text, jsonb)', array[
  ['''utm_content''];', '''utm_content'',''linkedin_url''];'],
  ['country, notes, custom_fields', 'country, notes, linkedin_url, custom_fields'],
  ['r.country, r.notes, cf', 'r.country, r.notes, r.linkedin_url, cf']]);

select pg_temp.patch('crm_web_form_submit(uuid, jsonb, text, jsonb)', array[
  ['country, notes, custom_fields', 'country, notes, linkedin_url, custom_fields'],
  ['r.country, r.notes, cf', 'r.country, r.notes, r.linkedin_url, cf']]);

-- ---- Daily limit -----------------------------------------------------------
create table if not exists public.crm_lead_finder_usage (
  account_id uuid not null,
  day        date not null,
  units      int  not null default 0,
  primary key (account_id, day)
);
alter table public.crm_lead_finder_usage enable row level security; -- no policies: functions only
revoke all on public.crm_lead_finder_usage from anon, authenticated;

-- Takes p_units from today's allowance of the caller's company and returns what
-- is left. 1 unit = about one paid search. Limits: 60 per company, 600 overall.
create or replace function public.crm_lead_finder_take(p_units int)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_acct uuid := crm_current_account_id();
  v_day  date := (now() at time zone 'Asia/Kolkata')::date;
  v_used int;
begin
  if v_acct is null then raise exception 'No CRM company for this user'; end if;
  if p_units is null or p_units not between 1 and 10 then raise exception 'Bad units'; end if;
  if (select coalesce(sum(units), 0) from crm_lead_finder_usage where day = v_day) + p_units > 600 then
    raise exception 'Lead Finder is very busy today. Please try again tomorrow.';
  end if;
  insert into crm_lead_finder_usage as u (account_id, day, units) values (v_acct, v_day, p_units)
  on conflict (account_id, day) do update set units = u.units + excluded.units
    where u.units + excluded.units <= 60
  returning units into v_used;
  if v_used is null then
    raise exception 'Your company has used all its Lead Finder searches for today. They reset at midnight.';
  end if;
  return 60 - v_used;
end $$;

-- ---- Duplicates and save ---------------------------------------------------
-- Which of these people are already leads of the caller's company (any owner):
-- same LinkedIn profile, or same name at the same company.
create or replace function public.crm_lead_finder_known(p_rows jsonb)
returns setof text language sql stable security definer set search_path = public as $$
  select r.external_id
    from jsonb_to_recordset(p_rows) r(external_id text, first_name text, last_name text, company_name text)
   where exists (
     select 1 from crm_leads l
      where l.account_id = crm_current_account_id()
        and (l.external_id = r.external_id
             or (nullif(btrim(r.company_name), '') is not null
                 and lower(btrim(l.company_name)) = lower(btrim(r.company_name))
                 and lower(btrim(concat_ws(' ', l.first_name, l.last_name)))
                   = lower(btrim(concat_ws(' ', r.first_name, r.last_name))))));
$$;

-- Security invoker: RLS applies; company and owner are always the caller's.
create or replace function public.crm_lead_finder_save(p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path = public as $$
declare v_acct uuid := crm_current_account_id(); v_ins int;
begin
  if v_acct is null then raise exception 'No CRM company for this user'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 100 then
    raise exception 'p_rows must be a JSON array of at most 100 rows';
  end if;
  insert into crm_leads (account_id, owner_id, external_id, first_name, last_name, title,
                         company_name, city, email, phone, website, linkedin_url, source, status, notes)
  select v_acct, auth.uid(), r.external_id, r.first_name, coalesce(nullif(r.last_name, ''), '—'), r.title,
         r.company_name, r.city, r.email, r.phone, r.website, r.linkedin_url, 'Lead Finder', 'new', r.notes
    from jsonb_populate_recordset(null::crm_leads, p_rows) r
   where r.external_id like 'linkedin:%'
     and r.external_id not in (select crm_lead_finder_known(p_rows))
  on conflict (account_id, external_id) where external_id is not null do nothing;
  get diagnostics v_ins = row_count;
  return jsonb_build_object('inserted', v_ins, 'skipped', jsonb_array_length(p_rows) - v_ins);
end $$;

revoke execute on function public.crm_lead_finder_take(int)    from public, anon;
revoke execute on function public.crm_lead_finder_known(jsonb) from public, anon;
revoke execute on function public.crm_lead_finder_save(jsonb)  from public, anon;
grant execute on function public.crm_lead_finder_take(int)    to authenticated;
grant execute on function public.crm_lead_finder_known(jsonb) to authenticated;
grant execute on function public.crm_lead_finder_save(jsonb)  to authenticated;

notify pgrst, 'reload schema';
