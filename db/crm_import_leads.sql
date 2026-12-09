-- Lead import (Zoho / other CRM exports), one batch per call.
-- Security invoker: RLS still applies; account_id is always the caller's company.
-- Rows with the same external_id (e.g. Zoho "Record Id") as an existing lead
-- update it instead of creating a duplicate; custom_fields are merged.
-- Applied live as migration "crm_import_leads".

create or replace function public.crm_import_leads(p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_acct uuid := crm_current_account_id();
  v_ins int;
  v_total int;
begin
  if v_acct is null then
    raise exception 'No CRM company for this user';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 1000 then
    raise exception 'p_rows must be a JSON array of at most 1000 rows';
  end if;

  with src as (
    select * from jsonb_populate_recordset(null::crm_leads, p_rows)
  ), up as (
    insert into crm_leads as t (
      account_id, owner_id, external_id, salutation, first_name, last_name, company_name,
      title, email, secondary_email, phone, mobile, status, source, industry, rating,
      est_value, currency, annual_revenue, no_of_employees, email_opt_out, website,
      street, city, state, zip_code, country, notes, custom_fields, created_at)
    select
      v_acct, coalesce(owner_id, auth.uid()), nullif(external_id, ''), salutation, first_name,
      coalesce(nullif(last_name, ''), '—'), company_name, title, email, secondary_email, phone,
      mobile, coalesce(nullif(status, ''), 'new'), source, industry, rating,
      coalesce(est_value, 0), coalesce(nullif(currency, ''), 'INR'), annual_revenue,
      no_of_employees, coalesce(email_opt_out, false), website, street, city, state, zip_code,
      country, notes, coalesce(custom_fields, '{}'::jsonb), coalesce(created_at, now())
    from src
    on conflict (account_id, external_id) where external_id is not null do update set
      owner_id        = excluded.owner_id,
      salutation      = coalesce(excluded.salutation, t.salutation),
      first_name      = coalesce(excluded.first_name, t.first_name),
      last_name       = excluded.last_name,
      company_name    = coalesce(excluded.company_name, t.company_name),
      title           = coalesce(excluded.title, t.title),
      email           = coalesce(excluded.email, t.email),
      secondary_email = coalesce(excluded.secondary_email, t.secondary_email),
      phone           = coalesce(excluded.phone, t.phone),
      mobile          = coalesce(excluded.mobile, t.mobile),
      status          = excluded.status,
      source          = coalesce(excluded.source, t.source),
      industry        = coalesce(excluded.industry, t.industry),
      rating          = coalesce(excluded.rating, t.rating),
      annual_revenue  = coalesce(excluded.annual_revenue, t.annual_revenue),
      no_of_employees = coalesce(excluded.no_of_employees, t.no_of_employees),
      email_opt_out   = excluded.email_opt_out,
      website         = coalesce(excluded.website, t.website),
      street          = coalesce(excluded.street, t.street),
      city            = coalesce(excluded.city, t.city),
      state           = coalesce(excluded.state, t.state),
      zip_code        = coalesce(excluded.zip_code, t.zip_code),
      country         = coalesce(excluded.country, t.country),
      notes           = coalesce(excluded.notes, t.notes),
      custom_fields   = t.custom_fields || excluded.custom_fields
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) into v_ins, v_total from up;

  return jsonb_build_object('inserted', v_ins, 'updated', v_total - v_ins);
end;
$$;

revoke execute on function public.crm_import_leads(jsonb) from public, anon;
grant execute on function public.crm_import_leads(jsonb) to authenticated;
