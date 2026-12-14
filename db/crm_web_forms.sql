-- Web Forms (Zoho-style "Webforms"): admins build a lead form in Settings and
-- paste its code into Shopify, WordPress or any website. The public page
-- (form.html) uses only the anon key and two functions:
--   crm_web_form_get(id)            -> what to show
--   crm_web_form_submit(id, values) -> checks everything again, creates the lead
-- The public form id can only add leads to its own company; it reads no data.
-- Applied live as migration "crm_web_forms".

create table if not exists public.crm_web_forms (
  id             uuid primary key default gen_random_uuid(),
  account_id     uuid not null default crm_current_account_id(),
  name           text not null check (length(trim(name)) between 1 and 120),
  fields         jsonb not null default '[]'::jsonb check (jsonb_typeof(fields) = 'array'),    -- [{api_name, label, required}]
  settings       jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'), -- {title, description, button, color, success, redirect}
  lead_source    text not null default 'website',
  owner_id       uuid references public.crm_users(id) on delete set null,
  is_active      boolean not null default true,
  lead_count     int not null default 0,
  last_lead_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists crm_web_forms_account_idx on public.crm_web_forms (account_id);
create index if not exists crm_web_forms_owner_idx on public.crm_web_forms (owner_id);

alter table public.crm_web_forms enable row level security;
drop policy if exists crm_web_forms_admin on public.crm_web_forms;
create policy crm_web_forms_admin on public.crm_web_forms
  for all to authenticated
  using (account_id = (select crm_current_account_id()) and (select crm_is_admin()))
  with check (account_id = (select crm_current_account_id()) and (select crm_is_admin()));
revoke all on public.crm_web_forms from anon;

-- The lead owner must work in the same company.
create or replace function public.crm_web_form_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.owner_id is not null
     and (tg_op = 'INSERT' or new.owner_id is distinct from old.owner_id)
     and not exists (select 1 from crm_users where id = new.owner_id and account_id = new.account_id) then
    raise exception 'The lead owner must be a user of this company';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke execute on function public.crm_web_form_guard() from public, anon, authenticated;
drop trigger if exists trg_crm_web_forms_guard on public.crm_web_forms;
create trigger trg_crm_web_forms_guard before insert or update on public.crm_web_forms
  for each row execute function crm_web_form_guard();

-- Recent submissions, only for spam limits (hashed IP, kept 7 days).
create table if not exists public.crm_web_form_hits (
  id           bigint generated always as identity primary key,
  form_id      uuid not null references public.crm_web_forms(id) on delete cascade,
  ip_hash      text,
  values_hash  text not null,
  is_spam      boolean not null default false,
  created_at   timestamptz not null default now()
);
create index if not exists crm_web_form_hits_idx on public.crm_web_form_hits (form_id, created_at);
alter table public.crm_web_form_hits enable row level security; -- no policies: functions only
revoke all on public.crm_web_form_hits from anon, authenticated;

-- Form fields joined to the company's current field settings. Fields deleted
-- in Settings, and types a visitor cannot fill in, drop out by themselves.
create or replace function public.crm_web_form_fields(p_form crm_web_forms)
returns table (ord bigint, api_name text, label text, field_type text, is_system boolean, required boolean, options jsonb)
language sql stable security definer set search_path = public as $$
  select x.ord, f.api_name, coalesce(nullif(trim(x.v->>'label'), ''), f.label), f.field_type, f.is_system,
         coalesce((x.v->>'required')::boolean, false),
         case when jsonb_typeof(f.options) = 'array' then f.options else '[]'::jsonb end
    from jsonb_array_elements(p_form.fields) with ordinality x(v, ord)
    join crm_modules m on m.account_id = p_form.account_id and m.api_name = 'leads'
    join crm_fields f on f.module_id = m.id and f.api_name = x.v->>'api_name'
   where f.field_type in ('text','textarea','email','phone','url','picklist','multiselect','date','datetime',
                          'number','decimal','currency','percent','checkbox')
   order by x.ord;
$$;
revoke execute on function public.crm_web_form_fields(crm_web_forms) from public, anon, authenticated;

create or replace function public.crm_web_form_get(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare w crm_web_forms;
begin
  select * into w from crm_web_forms where id = p_id and is_active;
  if not found then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'settings', w.settings, 'fields', (
    select coalesce(jsonb_agg(jsonb_build_object('api_name', api_name, 'label', label, 'type', field_type,
                                                 'required', required, 'options', options) order by ord), '[]'::jsonb)
      from crm_web_form_fields(w)));
end $$;

-- p_trap is a hidden box people never see; only bots fill it.
create or replace function public.crm_web_form_submit(p_id uuid, p_values jsonb, p_trap text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  w       crm_web_forms;
  h       jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  v_ip    text;
  v_hash  text;
  f       record;
  raw     jsonb;
  t       text;
  val     jsonb;
  rec     jsonb := '{}';
  cf      jsonb := '{}';
  v_any   boolean := false;
  v_id    uuid;
begin
  select * into w from crm_web_forms where id = p_id and is_active;
  if not found then return jsonb_build_object('ok', false, 'error', 'This form is no longer available.'); end if;
  if p_values is null or jsonb_typeof(p_values) <> 'object' or length(p_values::text) > 30000 then
    return jsonb_build_object('ok', false, 'error', 'Please check the form and try again.');
  end if;

  v_ip := md5(p_id::text || coalesce(h->>'cf-connecting-ip', trim(split_part(h->>'x-forwarded-for', ',', 1)), ''));
  v_hash := md5(p_values::text);
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 0)); -- one at a time, so the limits hold
  delete from crm_web_form_hits where form_id = p_id and created_at < now() - interval '7 days';

  if coalesce(p_trap, '') <> '' then -- bot: say OK, save nothing
    insert into crm_web_form_hits (form_id, ip_hash, values_hash, is_spam) values (p_id, v_ip, v_hash, true);
    return jsonb_build_object('ok', true);
  end if;
  -- Double click, or a retry after a slow answer: the lead is already saved.
  if exists (select 1 from crm_web_form_hits where form_id = p_id and ip_hash = v_ip and values_hash = v_hash
              and not is_spam and created_at > now() - interval '2 minutes') then
    return jsonb_build_object('ok', true);
  end if;
  if (select count(*) from crm_web_form_hits where form_id = p_id and ip_hash = v_ip
        and created_at > now() - interval '10 minutes') >= 10
     or (select count(*) from crm_web_form_hits where form_id = p_id
        and created_at > now() - interval '1 hour') >= 500 then
    return jsonb_build_object('ok', false, 'error', 'Too many submissions. Please try again in a few minutes.');
  end if;

  for f in select * from crm_web_form_fields(w) loop
    raw := p_values -> f.api_name;
    t := trim(coalesce(p_values ->> f.api_name, ''));
    val := null;
    if f.field_type = 'checkbox' then
      val := to_jsonb(t = 'true');
      if f.required and t <> 'true' then t := ''; end if;
    elsif f.field_type = 'multiselect' then
      if jsonb_typeof(raw) = 'array' then
        select jsonb_agg(o->'value') into val from jsonb_array_elements(f.options) o where raw @> jsonb_build_array(o->'value');
      end if;
      t := case when val is null then '' else 'x' end;
    elsif t <> '' then
      if length(t) > 5000 then
        return jsonb_build_object('ok', false, 'field', f.api_name, 'error', f.label || ' is too long.');
      elsif f.field_type = 'email' and t !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
        return jsonb_build_object('ok', false, 'field', f.api_name, 'error', 'Enter a valid email address.');
      elsif f.field_type = 'phone' and (t !~ '^[0-9+() .-]+$' or length(regexp_replace(t, '\D', '', 'g')) not between 6 and 15) then
        return jsonb_build_object('ok', false, 'field', f.api_name, 'error', 'Enter a valid phone number.');
      elsif f.field_type = 'picklist' and not exists (select 1 from jsonb_array_elements(f.options) o where o->>'value' = t) then
        return jsonb_build_object('ok', false, 'field', f.api_name, 'error', 'Choose an option for ' || f.label || '.');
      elsif f.field_type in ('number','decimal','currency','percent') then
        if t !~ '^-?[0-9]{1,9}(\.[0-9]{1,6})?$' then
          return jsonb_build_object('ok', false, 'field', f.api_name, 'error', f.label || ' must be a number.');
        end if;
        val := to_jsonb(case when f.field_type = 'number' then round(t::numeric) else t::numeric end);
      elsif f.field_type in ('date','datetime') then
        begin
          val := to_jsonb(case when f.field_type = 'date' then to_char(t::date, 'YYYY-MM-DD')
                               else to_char(t::timestamptz at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end);
        exception when others then
          return jsonb_build_object('ok', false, 'field', f.api_name, 'error', 'Enter a valid date.');
        end;
      end if;
      val := coalesce(val, to_jsonb(t));
    end if;
    if f.required and t = '' then
      return jsonb_build_object('ok', false, 'field', f.api_name, 'error', f.label || ' is required.');
    end if;
    v_any := v_any or (t <> '' and t <> 'false');
    if val is not null then
      if f.is_system then rec := rec || jsonb_build_object(f.api_name, val);
      else cf := cf || jsonb_build_object(f.api_name, val); end if;
    end if;
  end loop;
  if not v_any then
    return jsonb_build_object('ok', false, 'error', 'Please fill in the form.');
  end if;

  insert into crm_leads (account_id, owner_id, salutation, first_name, last_name, company_name, title, email,
    secondary_email, phone, mobile, status, source, industry, rating, est_value, currency, annual_revenue,
    no_of_employees, website, email_opt_out, street, city, state, zip_code, country, notes, custom_fields)
  select w.account_id, w.owner_id, r.salutation, r.first_name,
    coalesce(r.last_name, r.first_name, r.company_name, r.email, r.mobile, r.phone, 'Web lead'),
    r.company_name, r.title, r.email, r.secondary_email, r.phone, r.mobile, 'new', w.lead_source, r.industry,
    r.rating, coalesce(r.est_value, 0), coalesce(r.currency, 'INR'), r.annual_revenue, r.no_of_employees,
    r.website, coalesce(r.email_opt_out, false), r.street, r.city, r.state, r.zip_code, r.country, r.notes, cf
  from jsonb_populate_record(null::crm_leads, rec) r
  returning id into v_id;

  insert into crm_web_form_hits (form_id, ip_hash, values_hash) values (p_id, v_ip, v_hash);
  update crm_web_forms set lead_count = lead_count + 1, last_lead_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function public.crm_web_form_get(uuid) from public;
revoke execute on function public.crm_web_form_submit(uuid, jsonb, text) from public;
grant execute on function public.crm_web_form_get(uuid) to anon, authenticated;
grant execute on function public.crm_web_form_submit(uuid, jsonb, text) to anon, authenticated;
