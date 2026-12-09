-- ============================================================
-- C-ORE CRM — Task #3 step 1: Modules & Fields foundation (Zoho-style)
--
-- What this adds (nothing existing is removed or renamed):
--   1. crm_pipelines + crm_pipeline_stages  — many pipelines per company,
--      each with its own stages. Every deal now belongs to a pipeline.
--   2. crm_modules + crm_fields             — the field layout each company
--      edits in Settings -> Modules & Fields (sections, 2 columns, order,
--      required, picklist options, unused items).
--   3. custom_fields jsonb on every CRM table — values of fields a company
--      adds itself (and unmatched columns from Zoho/other CRM imports).
--   4. crm_records                          — rows of modules a company
--      creates itself (e.g. "Projects", "Vendors").
--   5. Extra Zoho-standard lead columns (mobile, website, address, ...)
--      + external_id so re-importing the same Zoho file doesn't duplicate.
--   6. LOCKED fields — enforced here in the database, not only in the UI:
--        every module : Owner + its name field
--                       (Lead/Contact Last Name, Company Name, Deal Name,
--                        Activity Subject)
--        Leads        : Lead Status
--        Deals        : Pipeline + Stage
--      Locked = cannot be deleted, re-typed, made optional or hidden.
--      Other built-in fields can be hidden ("unused") but not deleted.
--   7. Only users with crm_users.role = 'admin' can change modules,
--      fields and pipelines. Everyone in the company can read them.
--
-- Every existing company is set up automatically (backfill at the end),
-- and every NEW signup is set up by a trigger.
--
-- HOW TO RUN: Supabase -> SQL Editor -> paste this whole file -> Run.
-- Safe to re-run. Checks to run afterwards are at the bottom.
-- ============================================================

-- ------------------------------------------------------------
-- 0. Helper: is the logged-in user an admin of their company?
-- ------------------------------------------------------------
create or replace function public.crm_is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from crm_users where id = auth.uid()), false);
$$;

-- ============================================================
-- 1. PIPELINES (Zoho-style: many per company, each with own stages)
-- ============================================================
create table if not exists public.crm_pipelines (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null,
  name        text not null,
  is_default  boolean not null default false,
  position    int not null default 0,
  created_at  timestamptz not null default now(),
  unique (account_id, name)
);
-- exactly one default pipeline per company
create unique index if not exists crm_pipelines_one_default
  on public.crm_pipelines (account_id) where is_default;

create table if not exists public.crm_pipeline_stages (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null,
  pipeline_id  uuid not null references public.crm_pipelines(id) on delete cascade,
  value        text not null,              -- what crm_deals.stage stores
  label        text not null,
  probability  int  not null default 0 check (probability between 0 and 100),
  kind         text not null default 'open' check (kind in ('open','won','lost')),
  position     int  not null default 0,
  unique (pipeline_id, value)
);
create index if not exists crm_pipeline_stages_pipeline_idx
  on public.crm_pipeline_stages (pipeline_id, position);

-- Deals: pipeline column; stage is now validated against the pipeline's
-- stages (trigger below) instead of the old fixed 6-value list.
alter table public.crm_deals
  add column if not exists pipeline_id uuid references public.crm_pipelines(id) on delete restrict;
alter table public.crm_deals drop constraint if exists crm_deals_stage_check;
create index if not exists crm_deals_pipeline_idx on public.crm_deals (pipeline_id, stage);

-- ============================================================
-- 2. MODULES & FIELDS
-- ============================================================
create table if not exists public.crm_modules (
  id              uuid primary key default gen_random_uuid(),
  account_id      uuid not null,
  api_name        text not null,     -- system: leads|contacts|organizations|deals|activities ; custom: cm_<name>
  label           text not null,     -- plural, shown in the menu ("Leads")
  singular_label  text not null,     -- "Lead"
  is_system       boolean not null default false,
  table_name      text,              -- system modules: their real table; custom: null (rows live in crm_records)
  sections        jsonb not null default '["Information"]'::jsonb,  -- ordered section names
  position        int not null default 0,
  created_at      timestamptz not null default now(),
  unique (account_id, api_name)
);

create table if not exists public.crm_fields (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null,
  module_id   uuid not null references public.crm_modules(id) on delete cascade,
  api_name    text not null,         -- system: real column name ; custom: cf_<name> (key in custom_fields)
  label       text not null,
  field_type  text not null check (field_type in (
                'text','textarea','email','phone','picklist','multiselect',
                'date','datetime','number','decimal','currency','percent',
                'checkbox','url','user','lookup','pipeline','stage')),
  is_system   boolean not null default false,  -- backed by a real column
  is_locked   boolean not null default false,  -- mandatory field users can't remove/change
  required    boolean not null default false,
  -- picklist/multiselect: [{"label":"New","value":"new"}, ...]
  -- lookup: {"target":"organizations"}   (target = module api_name)
  options     jsonb not null default '[]'::jsonb,
  section     text not null default 'Information',
  col         smallint not null default 1 check (col in (1,2)),
  position    int not null default 0,
  is_unused   boolean not null default false,  -- hidden from the form ("Unused items")
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (module_id, api_name)
);
create index if not exists crm_fields_module_idx on public.crm_fields (module_id, section, col, position);

-- ============================================================
-- 3. custom_fields on every CRM table
-- ============================================================
alter table public.crm_leads         add column if not exists custom_fields jsonb not null default '{}'::jsonb;
alter table public.crm_contacts      add column if not exists custom_fields jsonb not null default '{}'::jsonb;
alter table public.crm_organizations add column if not exists custom_fields jsonb not null default '{}'::jsonb;
alter table public.crm_deals         add column if not exists custom_fields jsonb not null default '{}'::jsonb;
alter table public.crm_activities    add column if not exists custom_fields jsonb not null default '{}'::jsonb;
create index if not exists crm_leads_custom_fields_gin
  on public.crm_leads using gin (custom_fields jsonb_path_ops);

-- ============================================================
-- 4. crm_records — rows of company-created modules
-- ============================================================
create table if not exists public.crm_records (
  id             uuid primary key default gen_random_uuid(),
  account_id     uuid not null,
  module_id      uuid not null references public.crm_modules(id) on delete cascade,
  owner_id       uuid references public.crm_users(id) on delete set null,
  name           text,                         -- display name (for lists/search)
  custom_fields  jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists crm_records_module_idx
  on public.crm_records (account_id, module_id, created_at desc);

drop trigger if exists trg_crm_records_touch on public.crm_records;
create trigger trg_crm_records_touch before update on public.crm_records
  for each row execute function crm_touch_updated_at();
drop trigger if exists trg_crm_fields_touch on public.crm_fields;
create trigger trg_crm_fields_touch before update on public.crm_fields
  for each row execute function crm_touch_updated_at();

-- ============================================================
-- 5. Zoho-standard lead columns + re-import key
-- ============================================================
alter table public.crm_leads
  add column if not exists salutation       text,
  add column if not exists mobile           text,
  add column if not exists secondary_email  text,
  add column if not exists website          text,
  add column if not exists industry         text,
  add column if not exists rating           text,
  add column if not exists annual_revenue   numeric(16,2),
  add column if not exists no_of_employees  int,
  add column if not exists email_opt_out    boolean not null default false,
  add column if not exists street           text,
  add column if not exists city             text,
  add column if not exists state            text,
  add column if not exists zip_code         text,
  add column if not exists country          text,
  add column if not exists external_id      text,   -- e.g. Zoho "Record Id"
  add column if not exists updated_at       timestamptz not null default now();

drop trigger if exists trg_crm_leads_touch on public.crm_leads;
create trigger trg_crm_leads_touch before update on public.crm_leads
  for each row execute function crm_touch_updated_at();

-- Indexes for 50-60k leads: newest-first list, owner filter, re-import match.
create index if not exists crm_leads_account_created_idx on public.crm_leads (account_id, created_at desc);
create index if not exists crm_leads_account_owner_idx   on public.crm_leads (account_id, owner_id);
create unique index if not exists crm_leads_external_id_uq
  on public.crm_leads (account_id, external_id) where external_id is not null;

-- ============================================================
-- 6. GUARDS (locked fields, system modules, pipelines)
--    Seeding sets crm.seeding = 'on' so it may create system rows.
-- ============================================================
create or replace function public.crm_fields_guard()
returns trigger language plpgsql as $$
declare
  seeding boolean := coalesce(current_setting('crm.seeding', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if not seeding then
      if new.is_system or new.is_locked then
        raise exception 'Only built-in fields can be system/locked';
      end if;
      if new.api_name !~ '^cf_[a-z0-9_]{1,50}$' then
        raise exception 'Custom field api_name must look like cf_<name> (got %)', new.api_name;
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.is_locked then
      raise exception 'Field "%" is mandatory and cannot be deleted', old.label;
    end if;
    if old.is_system then
      raise exception 'Built-in field "%" cannot be deleted — mark it unused instead', old.label;
    end if;
    return old;
  end if;

  -- UPDATE
  if new.module_id <> old.module_id or new.api_name <> old.api_name
     or new.is_system <> old.is_system or new.account_id <> old.account_id then
    raise exception 'Field identity (module/api_name/system/account) cannot be changed';
  end if;
  if old.is_system and new.field_type <> old.field_type then
    raise exception 'Built-in field "%" cannot change type', old.label;
  end if;
  if old.is_locked and (not new.is_locked or not new.required or new.is_unused
                        or new.field_type <> old.field_type) then
    raise exception 'Field "%" is mandatory: it cannot be unlocked, made optional or hidden', old.label;
  end if;
  if not old.is_locked and new.is_locked and not seeding then
    raise exception 'Fields cannot be locked from the app';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_crm_fields_guard on public.crm_fields;
create trigger trg_crm_fields_guard before insert or update or delete on public.crm_fields
  for each row execute function public.crm_fields_guard();

create or replace function public.crm_modules_guard()
returns trigger language plpgsql as $$
declare
  seeding boolean := coalesce(current_setting('crm.seeding', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if not seeding and (new.is_system or new.table_name is not null
                        or new.api_name !~ '^cm_[a-z0-9_]{1,50}$') then
      raise exception 'Custom module api_name must look like cm_<name> and cannot be system';
    end if;
    return new;
  end if;
  if tg_op = 'DELETE' then
    if old.is_system then
      raise exception 'Built-in module "%" cannot be deleted', old.label;
    end if;
    return old;
  end if;
  if new.api_name <> old.api_name or new.is_system <> old.is_system
     or new.table_name is distinct from old.table_name or new.account_id <> old.account_id then
    raise exception 'Module identity (api_name/system/table/account) cannot be changed';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_crm_modules_guard on public.crm_modules;
create trigger trg_crm_modules_guard before insert or update or delete on public.crm_modules
  for each row execute function public.crm_modules_guard();

-- Pipelines: the default one can't be deleted; a stage still used by deals can't be deleted.
create or replace function public.crm_pipelines_guard()
returns trigger language plpgsql as $$
begin
  if old.is_default then
    raise exception 'The default pipeline cannot be deleted';
  end if;
  return old;   -- deals still using it are protected by the FK (on delete restrict)
end;
$$;
drop trigger if exists trg_crm_pipelines_guard on public.crm_pipelines;
create trigger trg_crm_pipelines_guard before delete on public.crm_pipelines
  for each row execute function public.crm_pipelines_guard();

create or replace function public.crm_pipeline_stages_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from crm_deals where pipeline_id = old.pipeline_id and stage = old.value) then
    raise exception 'Stage "%" is used by deals — move those deals first', old.label;
  end if;
  return old;
end;
$$;
drop trigger if exists trg_crm_pipeline_stages_guard on public.crm_pipeline_stages;
create trigger trg_crm_pipeline_stages_guard before delete on public.crm_pipeline_stages
  for each row execute function public.crm_pipeline_stages_guard();

-- ============================================================
-- 7. SEED: set up one company (pipeline, stages, modules, fields).
--    Idempotent: safe to call again; never overwrites admin edits.
-- ============================================================
create or replace function public.crm_seed_account(p_account uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_pipeline uuid;
begin
  perform set_config('crm.seeding', 'on', true);

  -- Default pipeline + standard stages (only if the company has no pipeline yet)
  if not exists (select 1 from crm_pipelines where account_id = p_account) then
    insert into crm_pipelines (account_id, name, is_default, position)
    values (p_account, 'Standard Pipeline', true, 0)
    returning id into v_pipeline;

    insert into crm_pipeline_stages (account_id, pipeline_id, value, label, probability, kind, position)
    values
      (p_account, v_pipeline, 'lead',        'Lead',        10,  'open', 1),
      (p_account, v_pipeline, 'qualified',   'Qualified',   25,  'open', 2),
      (p_account, v_pipeline, 'proposal',    'Proposal',    50,  'open', 3),
      (p_account, v_pipeline, 'negotiation', 'Negotiation', 75,  'open', 4),
      (p_account, v_pipeline, 'won',         'Won',         100, 'won',  5),
      (p_account, v_pipeline, 'lost',        'Lost',        0,   'lost', 6);
  end if;

  -- System modules
  insert into crm_modules (account_id, api_name, label, singular_label, is_system, table_name, sections, position)
  values
    (p_account, 'leads',         'Leads',      'Lead',     true, 'crm_leads',
       '["Lead Information","Address Information","Description Information"]', 1),
    (p_account, 'contacts',      'Contacts',   'Contact',  true, 'crm_contacts',
       '["Contact Information"]', 2),
    (p_account, 'organizations', 'Companies',  'Company',  true, 'crm_organizations',
       '["Company Information","Address Information"]', 3),
    (p_account, 'deals',         'Deals',      'Deal',     true, 'crm_deals',
       '["Deal Information","Description Information"]', 4),
    (p_account, 'activities',    'Activities', 'Activity', true, 'crm_activities',
       '["Activity Information"]', 5)
  on conflict (account_id, api_name) do nothing;

  -- System fields: (module, api_name, label, type, locked, required, section, col, position, options)
  insert into crm_fields (account_id, module_id, api_name, label, field_type,
                          is_system, is_locked, required, section, col, position, options)
  select p_account, m.id, v.api_name, v.label, v.field_type,
         true, v.locked, v.req, v.section, v.col, v.pos, v.opts::jsonb
  from (values
    -- LEADS
    ('leads','owner_id',        'Lead Owner',       'user',     true,  true,  'Lead Information', 1, 1, '[]'),
    ('leads','last_name',       'Last Name',        'text',     true,  true,  'Lead Information', 2, 1, '[]'),
    ('leads','salutation',      'Salutation',       'picklist', false, false, 'Lead Information', 1, 2,
       '[{"label":"Mr.","value":"Mr."},{"label":"Mrs.","value":"Mrs."},{"label":"Ms.","value":"Ms."},{"label":"Dr.","value":"Dr."},{"label":"Prof.","value":"Prof."}]'),
    ('leads','first_name',      'First Name',       'text',     false, false, 'Lead Information', 2, 2, '[]'),
    ('leads','company_name',    'Company',          'text',     false, false, 'Lead Information', 1, 3, '[]'),
    ('leads','title',           'Title',            'text',     false, false, 'Lead Information', 2, 3, '[]'),
    ('leads','email',           'Email',            'email',    false, false, 'Lead Information', 1, 4, '[]'),
    ('leads','secondary_email', 'Secondary Email',  'email',    false, false, 'Lead Information', 2, 4, '[]'),
    ('leads','phone',           'Phone',            'phone',    false, false, 'Lead Information', 1, 5, '[]'),
    ('leads','mobile',          'Mobile',           'phone',    false, false, 'Lead Information', 2, 5, '[]'),
    ('leads','status',          'Lead Status',      'picklist', true,  true,  'Lead Information', 1, 6,
       '[{"label":"New","value":"new"},{"label":"Contacted","value":"contacted"},{"label":"Qualified","value":"qualified"},{"label":"Unqualified","value":"unqualified"},{"label":"Converted","value":"converted"}]'),
    ('leads','source',          'Lead Source',      'picklist', false, false, 'Lead Information', 2, 6,
       '[{"label":"Referral","value":"referral"},{"label":"Website","value":"website"},{"label":"Cold outreach","value":"cold_outreach"},{"label":"Event","value":"event"},{"label":"Partner","value":"partner"},{"label":"Other","value":"other"}]'),
    ('leads','industry',        'Industry',         'text',     false, false, 'Lead Information', 1, 7, '[]'),
    ('leads','rating',          'Rating',           'picklist', false, false, 'Lead Information', 2, 7,
       '[{"label":"Hot","value":"hot"},{"label":"Warm","value":"warm"},{"label":"Cold","value":"cold"}]'),
    ('leads','est_value',       'Est. Value',       'currency', false, false, 'Lead Information', 1, 8, '[]'),
    ('leads','currency',        'Currency',         'picklist', false, false, 'Lead Information', 2, 8,
       '[{"label":"INR ₹","value":"INR"},{"label":"USD $","value":"USD"},{"label":"EUR €","value":"EUR"}]'),
    ('leads','annual_revenue',  'Annual Revenue',   'currency', false, false, 'Lead Information', 1, 9, '[]'),
    ('leads','no_of_employees', 'No. of Employees', 'number',   false, false, 'Lead Information', 2, 9, '[]'),
    ('leads','website',         'Website',          'url',      false, false, 'Lead Information', 1, 10, '[]'),
    ('leads','email_opt_out',   'Email Opt Out',    'checkbox', false, false, 'Lead Information', 2, 10, '[]'),
    ('leads','street',          'Street',           'text',     false, false, 'Address Information', 1, 1, '[]'),
    ('leads','city',            'City',             'text',     false, false, 'Address Information', 2, 1, '[]'),
    ('leads','state',           'State',            'text',     false, false, 'Address Information', 1, 2, '[]'),
    ('leads','zip_code',        'Zip Code',         'text',     false, false, 'Address Information', 2, 2, '[]'),
    ('leads','country',         'Country',          'text',     false, false, 'Address Information', 1, 3, '[]'),
    ('leads','notes',           'Description',      'textarea', false, false, 'Description Information', 1, 1, '[]'),
    -- CONTACTS
    ('contacts','owner_id',        'Contact Owner', 'user',     true,  true,  'Contact Information', 1, 1, '[]'),
    ('contacts','last_name',       'Last Name',     'text',     true,  true,  'Contact Information', 2, 1, '[]'),
    ('contacts','first_name',      'First Name',    'text',     false, false, 'Contact Information', 1, 2, '[]'),
    ('contacts','title',           'Title',         'text',     false, false, 'Contact Information', 2, 2, '[]'),
    ('contacts','organization_id', 'Company',       'lookup',   false, false, 'Contact Information', 1, 3, '{"target":"organizations"}'),
    ('contacts','email',           'Email',         'email',    false, false, 'Contact Information', 2, 3, '[]'),
    ('contacts','phone',           'Phone',         'phone',    false, false, 'Contact Information', 1, 4, '[]'),
    ('contacts','mobile',          'Mobile',        'phone',    false, false, 'Contact Information', 2, 4, '[]'),
    ('contacts','whatsapp',        'WhatsApp',      'phone',    false, false, 'Contact Information', 2, 6, '[]'),
    ('contacts','status',          'Status',        'picklist', false, false, 'Contact Information', 1, 5,
       '[{"label":"Lead","value":"lead"},{"label":"Prospect","value":"prospect"},{"label":"Customer","value":"customer"},{"label":"Inactive","value":"inactive"}]'),
    ('contacts','source',          'Lead Source',   'picklist', false, false, 'Contact Information', 2, 5,
       '[{"label":"Referral","value":"referral"},{"label":"Website","value":"website"},{"label":"Cold outreach","value":"cold_outreach"},{"label":"Event","value":"event"},{"label":"Partner","value":"partner"},{"label":"Other","value":"other"}]'),
    -- COMPANIES
    ('organizations','owner_id',         'Company Owner',  'user',     true,  true,  'Company Information', 1, 1, '[]'),
    ('organizations','name',             'Company Name',   'text',     true,  true,  'Company Information', 2, 1, '[]'),
    ('organizations','website',          'Website',        'url',      false, false, 'Company Information', 1, 2, '[]'),
    ('organizations','industry',         'Industry',       'text',     false, false, 'Company Information', 2, 2, '[]'),
    ('organizations','size_band',        'Company Size',   'text',     false, false, 'Company Information', 1, 3, '[]'),
    ('organizations','email',            'Email',          'email',    false, false, 'Company Information', 2, 3, '[]'),
    ('organizations','phone',            'Phone',          'phone',    false, false, 'Company Information', 1, 4, '[]'),
    ('organizations','tally_party_name', 'Tally Party Name','text',    false, false, 'Company Information', 2, 4, '[]'),
    ('organizations','address',          'Street',         'text',     false, false, 'Address Information', 1, 1, '[]'),
    ('organizations','city',             'City',           'text',     false, false, 'Address Information', 2, 1, '[]'),
    ('organizations','state',            'State',          'text',     false, false, 'Address Information', 1, 2, '[]'),
    ('organizations','country',          'Country',        'text',     false, false, 'Address Information', 2, 2, '[]'),
    -- DEALS
    ('deals','owner_id',            'Deal Owner',          'user',     true,  true,  'Deal Information', 1, 1, '[]'),
    ('deals','name',                'Deal Name',           'text',     true,  true,  'Deal Information', 2, 1, '[]'),
    ('deals','pipeline_id',         'Pipeline',            'pipeline', true,  true,  'Deal Information', 1, 2, '[]'),
    ('deals','stage',               'Stage',               'stage',    true,  true,  'Deal Information', 2, 2, '[]'),
    ('deals','organization_id',     'Company',             'lookup',   false, false, 'Deal Information', 1, 3, '{"target":"organizations"}'),
    ('deals','primary_contact_id',  'Contact',             'lookup',   false, false, 'Deal Information', 2, 3, '{"target":"contacts"}'),
    ('deals','value',               'Amount',              'currency', false, false, 'Deal Information', 1, 4, '[]'),
    ('deals','currency',            'Currency',            'picklist', false, false, 'Deal Information', 2, 4,
       '[{"label":"INR ₹","value":"INR"},{"label":"USD $","value":"USD"},{"label":"EUR €","value":"EUR"}]'),
    ('deals','probability',         'Probability (%)',     'percent',  false, false, 'Deal Information', 1, 5, '[]'),
    ('deals','expected_close_date', 'Closing Date',        'date',     false, false, 'Deal Information', 2, 5, '[]'),
    ('deals','status',              'Status',              'picklist', false, false, 'Deal Information', 1, 6,
       '[{"label":"Open","value":"open"},{"label":"Won","value":"won"},{"label":"Lost","value":"lost"}]'),
    ('deals','source',              'Lead Source',         'picklist', false, false, 'Deal Information', 2, 6,
       '[{"label":"Referral","value":"referral"},{"label":"Website","value":"website"},{"label":"Cold outreach","value":"cold_outreach"},{"label":"Event","value":"event"},{"label":"Partner","value":"partner"},{"label":"Other","value":"other"}]'),
    ('deals','lost_reason',         'Lost Reason',         'textarea', false, false, 'Description Information', 1, 1, '[]'),
    -- ACTIVITIES
    ('activities','owner_id',        'Activity Owner', 'user',     true,  true,  'Activity Information', 1, 1, '[]'),
    ('activities','subject',         'Subject',        'text',     true,  true,  'Activity Information', 2, 1, '[]'),
    ('activities','type',            'Type',           'picklist', false, true,  'Activity Information', 1, 2,
       '[{"label":"Call","value":"call"},{"label":"Meeting","value":"meeting"},{"label":"Email","value":"email"},{"label":"Task","value":"task"},{"label":"Note","value":"note"}]'),
    ('activities','due_date',        'Due Date',       'datetime', false, false, 'Activity Information', 2, 2, '[]'),
    ('activities','organization_id', 'Company',        'lookup',   false, false, 'Activity Information', 1, 3, '{"target":"organizations"}'),
    ('activities','contact_id',      'Contact',        'lookup',   false, false, 'Activity Information', 2, 3, '{"target":"contacts"}'),
    ('activities','deal_id',         'Deal',           'lookup',   false, false, 'Activity Information', 1, 4, '{"target":"deals"}'),
    ('activities','done',            'Done',           'checkbox', false, false, 'Activity Information', 2, 4, '[]'),
    ('activities','description',     'Description',    'textarea', false, false, 'Activity Information', 1, 5, '[]')
  ) as v(module, api_name, label, field_type, locked, req, section, col, pos, opts)
  join crm_modules m on m.account_id = p_account and m.api_name = v.module
  on conflict (module_id, api_name) do nothing;

  perform set_config('crm.seeding', 'off', true);
end;
$$;

-- Never callable from the app (anon/authenticated) — only triggers and the SQL editor.
revoke all on function public.crm_seed_account(uuid) from public, anon, authenticated;

-- New signups: seed their company as soon as their crm_users row appears.
create or replace function public.crm_users_seed_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform crm_seed_account(new.account_id);
  return new;
end;
$$;
drop trigger if exists trg_crm_users_seed on public.crm_users;
create trigger trg_crm_users_seed after insert on public.crm_users
  for each row execute function public.crm_users_seed_trigger();

-- Deals: fill pipeline (company default) if missing; stage must belong to the pipeline.
create or replace function public.crm_deals_pipeline_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.pipeline_id is null then
    select id into new.pipeline_id from crm_pipelines
      where account_id = new.account_id and is_default;
    if new.pipeline_id is null then
      perform crm_seed_account(new.account_id);
      select id into new.pipeline_id from crm_pipelines
        where account_id = new.account_id and is_default;
    end if;
  end if;
  if not exists (select 1 from crm_pipelines
                 where id = new.pipeline_id and account_id = new.account_id) then
    raise exception 'Pipeline does not belong to this company';
  end if;
  if not exists (select 1 from crm_pipeline_stages
                 where pipeline_id = new.pipeline_id and value = new.stage) then
    raise exception 'Stage "%" is not a stage of this pipeline', new.stage;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_crm_deals_pipeline on public.crm_deals;
create trigger trg_crm_deals_pipeline before insert or update of pipeline_id, stage, account_id
  on public.crm_deals for each row execute function public.crm_deals_pipeline_guard();

-- ============================================================
-- 8. ROW-LEVEL SECURITY
--    read: everyone in the company ; write settings: admins only
-- ============================================================
alter table public.crm_pipelines        enable row level security;
alter table public.crm_pipeline_stages  enable row level security;
alter table public.crm_modules          enable row level security;
alter table public.crm_fields           enable row level security;
alter table public.crm_records          enable row level security;

drop policy if exists crm_pipelines_read  on public.crm_pipelines;
drop policy if exists crm_pipelines_admin on public.crm_pipelines;
create policy crm_pipelines_read  on public.crm_pipelines for select
  using (account_id = crm_current_account_id());
create policy crm_pipelines_admin on public.crm_pipelines for all
  using (account_id = crm_current_account_id() and crm_is_admin())
  with check (account_id = crm_current_account_id() and crm_is_admin());

drop policy if exists crm_stages_read  on public.crm_pipeline_stages;
drop policy if exists crm_stages_admin on public.crm_pipeline_stages;
create policy crm_stages_read  on public.crm_pipeline_stages for select
  using (account_id = crm_current_account_id());
create policy crm_stages_admin on public.crm_pipeline_stages for all
  using (account_id = crm_current_account_id() and crm_is_admin())
  with check (account_id = crm_current_account_id() and crm_is_admin()
              and pipeline_id in (select id from crm_pipelines where account_id = crm_current_account_id()));

drop policy if exists crm_modules_read  on public.crm_modules;
drop policy if exists crm_modules_admin on public.crm_modules;
create policy crm_modules_read  on public.crm_modules for select
  using (account_id = crm_current_account_id());
create policy crm_modules_admin on public.crm_modules for all
  using (account_id = crm_current_account_id() and crm_is_admin())
  with check (account_id = crm_current_account_id() and crm_is_admin());

drop policy if exists crm_fields_read  on public.crm_fields;
drop policy if exists crm_fields_admin on public.crm_fields;
create policy crm_fields_read  on public.crm_fields for select
  using (account_id = crm_current_account_id());
create policy crm_fields_admin on public.crm_fields for all
  using (account_id = crm_current_account_id() and crm_is_admin())
  with check (account_id = crm_current_account_id() and crm_is_admin()
              and module_id in (select id from crm_modules where account_id = crm_current_account_id()));

drop policy if exists crm_records_rw on public.crm_records;
create policy crm_records_rw on public.crm_records for all
  using (account_id = crm_current_account_id())
  with check (account_id = crm_current_account_id()
              and module_id in (select id from crm_modules where account_id = crm_current_account_id()));

-- ============================================================
-- 9. BACKFILL existing companies, then make pipeline mandatory on deals
-- ============================================================
select public.crm_seed_account(a.account_id)
from (select account_id from public.crm_users
      union select account_id from public.crm_deals) a;

update public.crm_deals d
   set pipeline_id = p.id
  from public.crm_pipelines p
 where p.account_id = d.account_id and p.is_default and d.pipeline_id is null;

alter table public.crm_deals alter column pipeline_id set not null;

-- Hardening (Supabase advisor): fixed search_path; trigger functions not callable via the API.
alter function public.crm_fields_guard()    set search_path = public;
alter function public.crm_modules_guard()   set search_path = public;
alter function public.crm_pipelines_guard() set search_path = public;
revoke execute on function public.crm_deals_pipeline_guard()  from public, anon, authenticated;
revoke execute on function public.crm_pipeline_stages_guard() from public, anon, authenticated;
revoke execute on function public.crm_users_seed_trigger()    from public, anon, authenticated;
revoke execute on function public.crm_is_admin() from public, anon;
grant  execute on function public.crm_is_admin() to authenticated;

-- ============================================================
-- CHECKS — run these after the file (each shows what "good" looks like)
-- ============================================================
-- A) Every company has 1 default pipeline, 5 modules, 71 fields  (expect 0 rows):
--   select a.account_id,
--          (select count(*) from crm_pipelines p where p.account_id = a.account_id and p.is_default) as default_pipelines,
--          (select count(*) from crm_modules  m where m.account_id = a.account_id) as modules,
--          (select count(*) from crm_fields   f where f.account_id = a.account_id) as fields
--   from (select distinct account_id from crm_users) a
--   where (select count(*) from crm_pipelines p where p.account_id = a.account_id and p.is_default) <> 1
--      or (select count(*) from crm_modules  m where m.account_id = a.account_id) <> 5
--      or (select count(*) from crm_fields   f where f.account_id = a.account_id) <> 71;
--
-- B) No deal without a pipeline (expect 0):
--   select count(*) from crm_deals where pipeline_id is null;
--
-- C) Locked fields per module (expect leads 3, contacts 2, organizations 2, deals 4, activities 2):
--   select m.api_name, count(*) from crm_fields f join crm_modules m on m.id = f.module_id
--   where f.is_locked and m.account_id = (select account_id from crm_users limit 1)
--   group by 1 order by 1;
--
-- D) Lock really works (expect: ERROR  Field "Last Name" is mandatory and cannot be deleted).
--    Nothing is deleted — the trigger refuses it:
--   delete from crm_fields where api_name = 'last_name'
--     and module_id in (select id from crm_modules where api_name = 'leads');
