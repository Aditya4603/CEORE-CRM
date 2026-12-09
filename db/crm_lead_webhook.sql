-- Inbound lead webhook (website forms, IndiaMart, Facebook Ads, Zapier ...).
-- Each company has one active secret key. The public edge function
-- crm-lead-webhook passes the key + posted fields to crm_webhook_create_lead,
-- which maps them onto lead fields the same way the CSV import does.
-- Applied live as migration "crm_lead_webhook".

create table if not exists public.crm_webhook_keys (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null,
  token        text not null unique,
  owner_id     uuid references public.crm_users(id) on delete set null, -- owner of incoming leads
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz,
  last_used_at timestamptz,
  lead_count   int not null default 0
);
create unique index if not exists crm_webhook_keys_active_uq
  on public.crm_webhook_keys (account_id) where revoked_at is null;

alter table public.crm_webhook_keys enable row level security;
drop policy if exists crm_webhook_keys_admin_read on public.crm_webhook_keys;
create policy crm_webhook_keys_admin_read on public.crm_webhook_keys
  for select to authenticated
  using (account_id = crm_current_account_id() and crm_is_admin());
-- No insert/update/delete policies: keys change only through crm_webhook_rotate().

-- Admin: revoke the current key and create a new one. Returns the new token.
create or replace function public.crm_webhook_rotate()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_acct uuid := crm_current_account_id();
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if v_acct is null or not crm_is_admin() then
    raise exception 'Only admins can manage the lead webhook';
  end if;
  update crm_webhook_keys set revoked_at = now() where account_id = v_acct and revoked_at is null;
  insert into crm_webhook_keys (account_id, token, owner_id) values (v_acct, v_token, auth.uid());
  return v_token;
end;
$$;

-- Public intake: key + flat JSON of posted fields -> one new lead.
create or replace function public.crm_webhook_create_lead(p_token text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  k        crm_webhook_keys;
  v_mod    uuid;
  rec      jsonb := '{}'::jsonb;
  cf       jsonb := '{}'::jsonb;
  extras   text := '';
  kv       record;
  nk       text;
  col      text;
  f        record;
  v_name   text;
  v_id     uuid;
  -- built-in columns a sender may fill directly
  cols     text[] := array['salutation','first_name','last_name','company_name','title','email',
                       'secondary_email','phone','mobile','status','source','industry','rating',
                       'est_value','currency','annual_revenue','no_of_employees','website','street',
                       'city','state','zip_code','country','notes','external_id'];
begin
  select * into k from crm_webhook_keys where token = p_token and revoked_at is null;
  if not found then
    raise exception 'Invalid or revoked webhook key' using errcode = '28000';
  end if;
  if jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Send the lead as a JSON object or form fields';
  end if;

  select id into v_mod from crm_modules where account_id = k.account_id and api_name = 'leads';

  for kv in select key, value from jsonb_each(p_payload) loop
    continue when kv.value is null or kv.value = 'null'::jsonb;
    nk := trim(both '_' from lower(regexp_replace(kv.key, '[^a-zA-Z0-9]+', '_', 'g')));
    col := case
      when nk = any(cols) then nk
      when nk in ('company','organization','organisation','company_name','sender_company') then 'company_name'
      when nk in ('sender_city') then 'city'
      when nk in ('sender_state') then 'state'
      when nk in ('sender_pincode') then 'zip_code'
      when nk in ('sender_address') then 'street'
      when nk in ('sender_country_iso') then 'country'
      when nk in ('sender_email_alt') then 'secondary_email'
      when nk in ('query_message') then 'notes'
      when nk in ('lead_source','utm_source_name') then 'source'
      when nk in ('lead_status') then 'status'
      when nk in ('description','message','comments','comment','query','requirement') then 'notes'
      when nk in ('phone_number','contact_number','telephone') then 'phone'
      when nk in ('mobile_number','mobile_no','whatsapp','whatsapp_number','sender_mobile') then 'mobile'
      when nk in ('email_address','sender_email') then 'email'
      when nk in ('zip','zipcode','pincode','pin_code','postal_code') then 'zip_code'
      when nk in ('record_id','lead_id','id','unique_query_id') then 'external_id'
      when nk in ('firstname','fname','given_name') then 'first_name'
      when nk in ('lastname','lname','surname','family_name') then 'last_name'
      when nk in ('name','full_name','fullname','your_name','sender_name') then '__name'
      else null end;

    if col = '__name' then
      v_name := kv.value #>> '{}';
    elsif col is not null then
      rec := rec || jsonb_build_object(col, kv.value #>> '{}');
    else
      -- company field with the same label or api name (e.g. "Product Name" -> cf_product_name)
      select api_name, is_system into f from crm_fields
       where module_id = v_mod and is_unused = false
         and (api_name = nk or api_name = 'cf_' || nk
              or trim(both '_' from lower(regexp_replace(label, '[^a-zA-Z0-9]+', '_', 'g'))) = nk)
       limit 1;
      if found and f.is_system and f.api_name = any(cols) then
        rec := rec || jsonb_build_object(f.api_name, kv.value #>> '{}');
      elsif found and not f.is_system then
        cf := cf || jsonb_build_object(f.api_name, kv.value #>> '{}');
      else
        extras := extras || kv.key || ': ' || (kv.value #>> '{}') || E'\n';
      end if;
    end if;
  end loop;

  -- "Name" only: split into first/last (Last Name is mandatory).
  if v_name is not null and coalesce(rec->>'last_name', '') = '' then
    if position(' ' in trim(v_name)) > 0 and coalesce(rec->>'first_name', '') = '' then
      rec := rec || jsonb_build_object(
        'first_name', split_part(trim(v_name), ' ', 1),
        'last_name',  trim(substr(trim(v_name), position(' ' in trim(v_name)) + 1)));
    else
      rec := rec || jsonb_build_object('last_name', trim(v_name));
    end if;
  end if;
  if coalesce(rec->>'last_name', '') = '' then
    rec := rec || jsonb_build_object('last_name',
      coalesce(nullif(rec->>'email', ''), nullif(rec->>'mobile', ''), nullif(rec->>'phone', ''), 'Web lead'));
  end if;
  if extras <> '' then
    rec := rec || jsonb_build_object('notes', concat_ws(E'\n\n', nullif(rec->>'notes', ''), rtrim(extras, E'\n')));
  end if;

  insert into crm_leads (account_id, owner_id, external_id, salutation, first_name, last_name,
    company_name, title, email, secondary_email, phone, mobile, status, source, industry, rating,
    est_value, currency, annual_revenue, no_of_employees, website, street, city, state, zip_code,
    country, notes, custom_fields)
  select k.account_id, k.owner_id, nullif(r.external_id, ''), r.salutation, r.first_name, r.last_name,
    r.company_name, r.title, r.email, r.secondary_email, r.phone, r.mobile,
    coalesce(nullif(r.status, ''), 'new'), coalesce(nullif(r.source, ''), 'Webhook'), r.industry, r.rating,
    coalesce(r.est_value, 0), coalesce(nullif(r.currency, ''), 'INR'), r.annual_revenue,
    r.no_of_employees, r.website, r.street, r.city, r.state, r.zip_code, r.country, r.notes, cf
  from jsonb_populate_record(null::crm_leads, rec) r
  on conflict (account_id, external_id) where external_id is not null do nothing
  returning id into v_id;

  update crm_webhook_keys set last_used_at = now(), lead_count = lead_count + (v_id is not null)::int
   where id = k.id;

  if v_id is null then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  return jsonb_build_object('ok', true, 'lead_id', v_id);
end;
$$;

revoke execute on function public.crm_webhook_rotate() from public, anon;
grant execute on function public.crm_webhook_rotate() to authenticated;
revoke execute on function public.crm_webhook_create_lead(text, jsonb) from public;
grant execute on function public.crm_webhook_create_lead(text, jsonb) to anon, authenticated;
