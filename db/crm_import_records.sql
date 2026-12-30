-- Import companies, contacts and deals (Zoho / other CRM exports), one batch per call.
-- Same rules as crm_import_leads: RLS applies, account_id is always the caller's company,
-- and a row whose Record Id was imported before updates that record.
-- Links are made by the other CRM's id first, then by name when only one record has that name.
-- Names are matched in one pass per batch: with RLS on, an index on lower(name) is not used.

alter table public.crm_organizations add column if not exists external_id text;
alter table public.crm_contacts      add column if not exists external_id text;
alter table public.crm_deals         add column if not exists external_id text;
create unique index if not exists crm_organizations_external_id_uq on public.crm_organizations (account_id, external_id) where external_id is not null;
create unique index if not exists crm_contacts_external_id_uq      on public.crm_contacts      (account_id, external_id) where external_id is not null;
create unique index if not exists crm_deals_external_id_uq         on public.crm_deals         (account_id, external_id) where external_id is not null;

create or replace function public.crm_import_records(p_module text, p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_acct uuid := crm_current_account_id();
  v_ins int;
  v_total int;
  v_no_org int := 0;
  v_no_contact int := 0;
begin
  if v_acct is null then raise exception 'No CRM company for this user'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then
    raise exception 'p_rows must be a JSON array of at most 1000 rows';
  end if;

  if p_module = 'organizations' then
    with src as materialized (
      select * from jsonb_populate_recordset(null::crm_organizations, p_rows)
    ), up as (
      insert into crm_organizations as t (account_id, owner_id, external_id, name, website, industry, size_band, email, phone,
        address, city, state, country, tally_party_name, custom_fields, created_at, tags)
      select v_acct, coalesce(r.owner_id, auth.uid()), nullif(r.external_id, ''), coalesce(nullif(btrim(r.name), ''), '—'), r.website, r.industry,
        r.size_band, r.email, r.phone, r.address, r.city, r.state, r.country, r.tally_party_name, coalesce(r.custom_fields, '{}'), coalesce(r.created_at, now()), r.tags
        from src r
      on conflict (account_id, external_id) where external_id is not null do update set
        owner_id = coalesce((select s.owner_id from src s where s.external_id = excluded.external_id), t.owner_id),
        name = excluded.name, website = coalesce(excluded.website, t.website), industry = coalesce(excluded.industry, t.industry),
        size_band = coalesce(excluded.size_band, t.size_band), email = coalesce(excluded.email, t.email), phone = coalesce(excluded.phone, t.phone),
        address = coalesce(excluded.address, t.address), city = coalesce(excluded.city, t.city), state = coalesce(excluded.state, t.state),
        country = coalesce(excluded.country, t.country), tally_party_name = coalesce(excluded.tally_party_name, t.tally_party_name),
        custom_fields = t.custom_fields || excluded.custom_fields, tags = t.tags || excluded.tags
      returning (xmax = 0) as inserted)
    select count(*) filter (where inserted), count(*) into v_ins, v_total from up;

  elsif p_module = 'contacts' then
    with orgs as materialized (
      select lower(btrim(o.name)) as k, (array_agg(o.id))[1] as id from crm_organizations o
       where o.account_id = v_acct and lower(btrim(o.name)) in (select lower(btrim(x ->> 'org_name')) from jsonb_array_elements(p_rows) x)
       group by 1 having count(*) = 1
    ), src as materialized (
      select r.*, coalesce(
          (select o.id from crm_organizations o where o.account_id = v_acct and o.external_id = r.org_external_id),
          orgs.id) as org
        from jsonb_to_recordset(p_rows) r(external_id text, owner_id uuid, first_name text, last_name text, title text, email text, phone text, mobile text,
          whatsapp text, status text, source text, custom_fields jsonb, tags text[], created_at timestamptz, org_external_id text, org_name text)
        left join orgs on orgs.k = lower(btrim(r.org_name))
    ), up as (
      insert into crm_contacts as t (account_id, owner_id, external_id, organization_id, first_name, last_name, title, email, phone, mobile,
        whatsapp, status, source, custom_fields, created_at, tags)
      select v_acct, coalesce(owner_id, auth.uid()), nullif(external_id, ''), org, first_name, coalesce(nullif(last_name, ''), '—'), title, email, phone, mobile,
        whatsapp, coalesce(nullif(status, ''), 'lead'), source, coalesce(custom_fields, '{}'), coalesce(created_at, now()), tags from src
      on conflict (account_id, external_id) where external_id is not null do update set
        owner_id = coalesce((select s.owner_id from src s where s.external_id = excluded.external_id), t.owner_id),
        organization_id = coalesce(excluded.organization_id, t.organization_id), first_name = coalesce(excluded.first_name, t.first_name),
        last_name = excluded.last_name, title = coalesce(excluded.title, t.title), email = coalesce(excluded.email, t.email),
        phone = coalesce(excluded.phone, t.phone), mobile = coalesce(excluded.mobile, t.mobile), whatsapp = coalesce(excluded.whatsapp, t.whatsapp),
        status = coalesce((select nullif(s.status, '') from src s where s.external_id = excluded.external_id), t.status),
        source = coalesce(excluded.source, t.source), custom_fields = t.custom_fields || excluded.custom_fields, tags = t.tags || excluded.tags
      returning (xmax = 0) as inserted)
    select count(*) filter (where inserted), count(*),
           (select count(*) from src where org is null and coalesce(org_external_id, org_name, '') <> '')
      into v_ins, v_total, v_no_org from up;

  elsif p_module = 'deals' then
    with orgs as materialized (
      select lower(btrim(o.name)) as k, (array_agg(o.id))[1] as id from crm_organizations o
       where o.account_id = v_acct and lower(btrim(o.name)) in (select lower(btrim(x ->> 'org_name')) from jsonb_array_elements(p_rows) x)
       group by 1 having count(*) = 1
    ), s1 as materialized (
      select r.*, coalesce(
          (select o.id from crm_organizations o where o.account_id = v_acct and o.external_id = r.org_external_id),
          orgs.id) as org
        from jsonb_to_recordset(p_rows) r(external_id text, owner_id uuid, name text, pipeline_id uuid, stage text, value numeric, currency text,
          probability numeric, expected_close_date date, lost_reason text, source text, custom_fields jsonb, tags text[], created_at timestamptz,
          org_external_id text, org_name text, contact_external_id text, contact_name text)
        left join orgs on orgs.k = lower(btrim(r.org_name))
    ), people as materialized (
      select c.id, c.organization_id, lower(btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, ''))) as k from crm_contacts c
       where c.account_id = v_acct and lower(btrim(coalesce(c.first_name, '') || ' ' || coalesce(c.last_name, '')))
             in (select lower(btrim(x ->> 'contact_name')) from jsonb_array_elements(p_rows) x)
    ), at_org as materialized (
      select organization_id, k, (array_agg(id))[1] as id from people where organization_id is not null group by 1, 2 having count(*) = 1
    ), anywhere as materialized (
      select k, (array_agg(id))[1] as id from people group by 1 having count(*) = 1
    ), src as materialized (
      select s1.*, st.kind, coalesce(
          (select c.id from crm_contacts c where c.account_id = v_acct and c.external_id = s1.contact_external_id),
          at_org.id, anywhere.id) as contact
        from s1 left join crm_pipeline_stages st on st.pipeline_id = s1.pipeline_id and st.value = s1.stage
        left join at_org on at_org.organization_id = s1.org and at_org.k = lower(btrim(s1.contact_name))
        left join anywhere on anywhere.k = lower(btrim(s1.contact_name))
    ), up as (
      insert into crm_deals as t (account_id, owner_id, external_id, name, organization_id, primary_contact_id, pipeline_id, stage, value, currency,
        probability, expected_close_date, lost_reason, source, custom_fields, created_at, tags, closed_at)
      select v_acct, coalesce(owner_id, auth.uid()), nullif(external_id, ''), coalesce(nullif(btrim(name), ''), '—'), org, contact, pipeline_id, stage,
        coalesce(value, 0), coalesce(nullif(currency, ''), 'INR'), case when probability is not null then least(greatest(round(probability), 0), 100)::int end, expected_close_date, lost_reason, source,
        coalesce(custom_fields, '{}'), coalesce(created_at, now()), tags,
        -- Old won and lost deals keep their own date, so they do not count as closed today.
        case when kind in ('won', 'lost') then coalesce(expected_close_date::timestamptz, created_at) end from src
      on conflict (account_id, external_id) where external_id is not null do update set
        owner_id = coalesce((select s.owner_id from src s where s.external_id = excluded.external_id), t.owner_id),
        name = excluded.name, organization_id = coalesce(excluded.organization_id, t.organization_id),
        primary_contact_id = coalesce(excluded.primary_contact_id, t.primary_contact_id), pipeline_id = excluded.pipeline_id, stage = excluded.stage,
        value = coalesce((select s.value from src s where s.external_id = excluded.external_id), t.value), currency = excluded.currency,
        probability = excluded.probability, expected_close_date = coalesce(excluded.expected_close_date, t.expected_close_date),
        lost_reason = coalesce(excluded.lost_reason, t.lost_reason), source = coalesce(excluded.source, t.source),
        custom_fields = t.custom_fields || excluded.custom_fields, tags = t.tags || excluded.tags
      returning (xmax = 0) as inserted)
    select count(*) filter (where inserted), count(*),
           (select count(*) from src where org is null and coalesce(org_external_id, org_name, '') <> ''),
           (select count(*) from src where contact is null and coalesce(contact_external_id, contact_name, '') <> '')
      into v_ins, v_total, v_no_org, v_no_contact from up;

  else
    raise exception 'Unknown module';
  end if;

  return jsonb_build_object('inserted', v_ins, 'updated', v_total - v_ins, 'no_company', v_no_org, 'no_contact', v_no_contact);
end;
$$;

revoke execute on function public.crm_import_records(text, jsonb) from public, anon;
grant execute on function public.crm_import_records(text, jsonb) to authenticated;
