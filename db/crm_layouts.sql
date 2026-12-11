-- Step 2b: multiple layouts per module (Zoho-style), deal layouts linked to pipelines.
--
-- * Every module has exactly one "Standard" layout. Its arrangement is the one
--   stored on crm_fields (section/col/position/is_unused) + crm_modules.sections,
--   so everything built before keeps working unchanged.
-- * Other layouts keep their own arrangement in crm_layouts.sections/placement.
--   Fields themselves (label, type, options, required) are shared by all layouts.
-- * Records carry layout_id (null = Standard).
-- * A deal layout can be linked to some pipelines (crm_layout_pipelines).
--   No links = all pipelines. The database refuses a deal whose pipeline is
--   not linked to its layout, and refuses unlinking a pipeline that deals of
--   that layout still use.

-- 1. Tables -------------------------------------------------------------------
create table if not exists public.crm_layouts (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null,
  module_id   uuid not null references public.crm_modules(id) on delete cascade,
  name        text not null,
  is_standard boolean not null default false,
  sections    jsonb,
  placement   jsonb,
  position    int not null default 0,
  created_at  timestamptz not null default now()
);
create unique index if not exists crm_layouts_one_standard on public.crm_layouts (module_id) where is_standard;
create unique index if not exists crm_layouts_name_uniq on public.crm_layouts (module_id, lower(name));

create table if not exists public.crm_layout_pipelines (
  layout_id   uuid not null references public.crm_layouts(id) on delete cascade,
  pipeline_id uuid not null references public.crm_pipelines(id) on delete cascade,
  account_id  uuid not null,
  primary key (layout_id, pipeline_id)
);

alter table public.crm_leads         add column if not exists layout_id uuid references public.crm_layouts(id);
alter table public.crm_contacts      add column if not exists layout_id uuid references public.crm_layouts(id);
alter table public.crm_organizations add column if not exists layout_id uuid references public.crm_layouts(id);
alter table public.crm_deals         add column if not exists layout_id uuid references public.crm_layouts(id);

-- 2. Access: everyone in the company reads, only admins change -----------------
alter table public.crm_layouts enable row level security;
alter table public.crm_layout_pipelines enable row level security;
revoke all on public.crm_layouts, public.crm_layout_pipelines from anon;
grant select, insert, update, delete on public.crm_layouts, public.crm_layout_pipelines to authenticated;

drop policy if exists crm_layouts_read on public.crm_layouts;
create policy crm_layouts_read on public.crm_layouts for select
  using (account_id = crm_current_account_id());
drop policy if exists crm_layouts_admin on public.crm_layouts;
create policy crm_layouts_admin on public.crm_layouts for all
  using (account_id = crm_current_account_id() and crm_is_admin())
  with check (account_id = crm_current_account_id() and crm_is_admin());

drop policy if exists crm_layout_pipelines_read on public.crm_layout_pipelines;
create policy crm_layout_pipelines_read on public.crm_layout_pipelines for select
  using (account_id = crm_current_account_id());
drop policy if exists crm_layout_pipelines_admin on public.crm_layout_pipelines;
create policy crm_layout_pipelines_admin on public.crm_layout_pipelines for all
  using (account_id = crm_current_account_id() and crm_is_admin())
  with check (account_id = crm_current_account_id() and crm_is_admin());

-- 3. Layout rules --------------------------------------------------------------
create or replace function public.crm_layouts_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  m record;
  missing text;
begin
  if tg_op = 'DELETE' then
    if old.is_standard and exists (select 1 from crm_modules where id = old.module_id) then
      raise exception 'The Standard layout cannot be deleted';
    end if;
    return old;
  end if;

  select * into m from crm_modules where id = new.module_id;
  if not found then raise exception 'Module not found'; end if;
  new.account_id := m.account_id;
  new.name := btrim(coalesce(new.name, ''));
  if new.name = '' then raise exception 'A layout needs a name'; end if;

  if tg_op = 'UPDATE' and (new.module_id <> old.module_id or new.is_standard <> old.is_standard) then
    raise exception 'A layout cannot move to another module or change its type';
  end if;

  if new.is_standard then
    -- Standard keeps its arrangement on crm_fields / crm_modules.
    new.sections := null;
    new.placement := null;
    return new;
  end if;

  if jsonb_typeof(new.sections) is distinct from 'array' or jsonb_array_length(new.sections) = 0 then
    raise exception 'A layout needs at least one section';
  end if;
  if jsonb_typeof(new.placement) is distinct from 'array' then
    raise exception 'Layout fields are missing';
  end if;
  if exists (select 1 from jsonb_array_elements(new.placement) e
             where not exists (select 1 from crm_fields f
                               where f.id::text = e->>'field_id' and f.module_id = new.module_id)) then
    raise exception 'A layout can only use fields of its own module';
  end if;
  if exists (select 1 from jsonb_array_elements(new.placement) e where not (new.sections ? (e->>'section'))) then
    raise exception 'Every field must be inside one of the layout''s sections';
  end if;
  if (select count(*) <> count(distinct e->>'field_id') from jsonb_array_elements(new.placement) e) then
    raise exception 'A field can appear only once in a layout';
  end if;
  select string_agg(f.label, ', ' order by f.label) into missing
    from crm_fields f
   where f.module_id = new.module_id and f.is_locked
     and not exists (select 1 from jsonb_array_elements(new.placement) e where e->>'field_id' = f.id::text);
  if missing is not null then
    raise exception 'Mandatory field(s) % must be on every layout', missing;
  end if;
  return new;
end $$;

drop trigger if exists trg_crm_layouts_guard on public.crm_layouts;
create trigger trg_crm_layouts_guard before insert or update or delete on public.crm_layouts
  for each row execute function public.crm_layouts_guard();

-- Every module gets a Standard layout automatically (also for new companies).
create or replace function public.crm_modules_standard_layout() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into crm_layouts (account_id, module_id, name, is_standard, position)
  values (new.account_id, new.id, 'Standard', true, 0)
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists trg_crm_modules_standard_layout on public.crm_modules;
create trigger trg_crm_modules_standard_layout after insert on public.crm_modules
  for each row execute function public.crm_modules_standard_layout();

insert into public.crm_layouts (account_id, module_id, name, is_standard, position)
select m.account_id, m.id, 'Standard', true, 0 from public.crm_modules m
where not exists (select 1 from public.crm_layouts l where l.module_id = m.id and l.is_standard);

-- A deleted field disappears from every layout.
create or replace function public.crm_fields_drop_from_layouts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update crm_layouts
     set placement = (select coalesce(jsonb_agg(e), '[]'::jsonb)
                        from jsonb_array_elements(placement) e where e->>'field_id' <> old.id::text)
   where module_id = old.module_id and not is_standard
     and exists (select 1 from jsonb_array_elements(placement) e where e->>'field_id' = old.id::text);
  return old;
end $$;
drop trigger if exists trg_crm_fields_drop_from_layouts on public.crm_fields;
create trigger trg_crm_fields_drop_from_layouts after delete on public.crm_fields
  for each row execute function public.crm_fields_drop_from_layouts();

-- 4. Layout ↔ pipeline links ----------------------------------------------------
create or replace function public.crm_layout_pipelines_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  l record;
begin
  select l2.*, m.api_name into l from crm_layouts l2 join crm_modules m on m.id = l2.module_id
   where l2.id = new.layout_id;
  if not found then raise exception 'Layout not found'; end if;
  if l.api_name <> 'deals' then raise exception 'Only Deals layouts can be linked to pipelines'; end if;
  if not exists (select 1 from crm_pipelines where id = new.pipeline_id and account_id = l.account_id) then
    raise exception 'Pipeline does not belong to this company';
  end if;
  new.account_id := l.account_id;
  return new;
end $$;
drop trigger if exists trg_crm_layout_pipelines_guard on public.crm_layout_pipelines;
create trigger trg_crm_layout_pipelines_guard before insert or update on public.crm_layout_pipelines
  for each row execute function public.crm_layout_pipelines_guard();

-- Checked at commit: no deal may sit in a pipeline its layout is not linked to.
create or replace function public.crm_check_layout_pipelines() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  lid uuid := coalesce(new.layout_id, old.layout_id);
  l record;
  bad record;
begin
  select * into l from crm_layouts where id = lid;
  if not found then return null; end if;                       -- layout itself deleted
  if not exists (select 1 from crm_layout_pipelines where layout_id = lid) then return null; end if;
  select p.name, count(*) n into bad
    from crm_deals d join crm_pipelines p on p.id = d.pipeline_id
   where d.account_id = l.account_id
     and (d.layout_id = lid or (l.is_standard and d.layout_id is null))
     and not exists (select 1 from crm_layout_pipelines lp where lp.layout_id = lid and lp.pipeline_id = d.pipeline_id)
   group by p.name limit 1;
  if found then
    raise exception '% deal(s) with layout "%" are in pipeline "%". Move them first, or keep that pipeline linked.',
      bad.n, l.name, bad.name;
  end if;
  return null;
end $$;
drop trigger if exists trg_crm_layout_pipelines_check on public.crm_layout_pipelines;
create constraint trigger trg_crm_layout_pipelines_check after insert or update or delete on public.crm_layout_pipelines
  deferrable initially deferred for each row execute function public.crm_check_layout_pipelines();

-- 5. Records: layout must be this company's layout of the right module ----------
create or replace function public.crm_record_layout_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.layout_id is not null and not exists (
      select 1 from crm_layouts l join crm_modules m on m.id = l.module_id
       where l.id = new.layout_id and l.account_id = new.account_id and m.api_name = tg_argv[0]) then
    raise exception 'Layout does not belong to this company''s %', tg_argv[0];
  end if;
  return new;
end $$;
drop trigger if exists trg_crm_leads_layout on public.crm_leads;
create trigger trg_crm_leads_layout before insert or update of layout_id, account_id on public.crm_leads
  for each row execute function public.crm_record_layout_guard('leads');
drop trigger if exists trg_crm_contacts_layout on public.crm_contacts;
create trigger trg_crm_contacts_layout before insert or update of layout_id, account_id on public.crm_contacts
  for each row execute function public.crm_record_layout_guard('contacts');
drop trigger if exists trg_crm_orgs_layout on public.crm_organizations;
create trigger trg_crm_orgs_layout before insert or update of layout_id, account_id on public.crm_organizations
  for each row execute function public.crm_record_layout_guard('organizations');

-- Deals: the pipeline guard also enforces the layout's pipelines.
create or replace function public.crm_deals_pipeline_guard() returns trigger
language plpgsql set search_path = public as $$
declare
  s record;
  stage_changed boolean;
  v_layout uuid;
  v_layout_name text;
  v_restricted boolean := false;
begin
  if new.layout_id is not null then
    select l.id, l.name into v_layout, v_layout_name
      from crm_layouts l join crm_modules m on m.id = l.module_id
     where l.id = new.layout_id and l.account_id = new.account_id and m.api_name = 'deals';
    if v_layout is null then raise exception 'Layout does not belong to this company''s deals'; end if;
  else
    select l.id, l.name into v_layout, v_layout_name
      from crm_layouts l join crm_modules m on m.id = l.module_id
     where m.account_id = new.account_id and m.api_name = 'deals' and l.is_standard;
  end if;
  if v_layout is not null then
    v_restricted := exists (select 1 from crm_layout_pipelines where layout_id = v_layout);
  end if;

  if new.pipeline_id is null then
    if v_restricted then
      select lp.pipeline_id into new.pipeline_id
        from crm_layout_pipelines lp join crm_pipelines p on p.id = lp.pipeline_id
       where lp.layout_id = v_layout order by p.is_default desc, p.position, p.name limit 1;
    else
      select id into new.pipeline_id from crm_pipelines where account_id = new.account_id and is_default;
      if new.pipeline_id is null then
        perform crm_seed_account(new.account_id);
        select id into new.pipeline_id from crm_pipelines where account_id = new.account_id and is_default;
      end if;
    end if;
  end if;
  if not exists (select 1 from crm_pipelines where id = new.pipeline_id and account_id = new.account_id) then
    raise exception 'Pipeline does not belong to this company';
  end if;
  if v_restricted and not exists (select 1 from crm_layout_pipelines
                                  where layout_id = v_layout and pipeline_id = new.pipeline_id) then
    raise exception 'Pipeline "%" is not linked to layout "%"',
      (select name from crm_pipelines where id = new.pipeline_id), v_layout_name;
  end if;

  if new.stage is null then
    select value into new.stage from crm_pipeline_stages
      where pipeline_id = new.pipeline_id and kind = 'open' order by position limit 1;
  end if;
  select * into s from crm_pipeline_stages where pipeline_id = new.pipeline_id and value = new.stage;
  if not found then
    raise exception 'Stage "%" is not a stage of this pipeline', new.stage;
  end if;

  stage_changed := tg_op = 'INSERT' or new.stage is distinct from old.stage or new.pipeline_id is distinct from old.pipeline_id;

  new.status := s.kind;
  if s.kind = 'open' then
    new.closed_at := null;
  elsif new.closed_at is null or (tg_op = 'UPDATE' and old.status is distinct from s.kind) then
    new.closed_at := now();
  end if;

  if tg_op = 'INSERT' then
    if new.probability is null then new.probability := s.probability; end if;
  elsif stage_changed and new.probability is not distinct from old.probability then
    new.probability := s.probability;
  end if;
  return new;
end $$;

-- Deleting a pipeline must not silently turn a layout into "all pipelines".
create or replace function public.crm_delete_pipeline(p_id uuid, p_target uuid default null, p_map jsonb default '{}'::jsonb)
returns int language plpgsql set search_path = public as $$
declare
  st text;
  n int := 0;
  lone text;
begin
  if not crm_is_admin() then raise exception 'Only admins can delete pipelines'; end if;
  if exists (select 1 from crm_pipelines where id = p_id and is_default) then
    raise exception 'The default pipeline cannot be deleted — make another pipeline the default first';
  end if;
  select string_agg(l.name, ', ') into lone
    from crm_layouts l
   where exists (select 1 from crm_layout_pipelines lp where lp.layout_id = l.id and lp.pipeline_id = p_id)
     and (select count(*) from crm_layout_pipelines lp where lp.layout_id = l.id) = 1;
  if lone is not null then
    raise exception 'Layout(s) % use only this pipeline. Link another pipeline to them first (Settings → Modules → Deals).', lone;
  end if;
  if exists (select 1 from crm_deals where pipeline_id = p_id) then
    if p_target is null or p_target = p_id then raise exception 'Choose a pipeline to move its deals to'; end if;
    for st in select distinct stage from crm_deals where pipeline_id = p_id loop
      if coalesce(p_map->>st, '') = '' then
        raise exception 'Choose where deals in stage "%" go', st;
      end if;
    end loop;
    update crm_deals set pipeline_id = p_target, stage = p_map->>stage where pipeline_id = p_id;
    get diagnostics n = row_count;
  end if;
  delete from crm_pipelines where id = p_id;
  if not found then raise exception 'Pipeline not found, or you are not an admin'; end if;
  return n;
end $$;

-- 6. RPCs -------------------------------------------------------------------------
-- Create a layout as a copy of another one (Standard by default).
create or replace function public.crm_create_layout(p_module_id uuid, p_name text,
  p_clone_from uuid default null, p_pipelines uuid[] default '{}')
returns uuid language plpgsql set search_path = public as $$
declare
  m record;
  src record;
  secs jsonb;
  plc jsonb;
  new_id uuid;
begin
  if not crm_is_admin() then raise exception 'Only admins can create layouts'; end if;
  select * into m from crm_modules where id = p_module_id and account_id = crm_current_account_id();
  if not found then raise exception 'Module not found'; end if;

  if p_clone_from is not null then
    select * into src from crm_layouts where id = p_clone_from and module_id = p_module_id;
    if not found then raise exception 'Layout to copy not found'; end if;
  else
    select * into src from crm_layouts where module_id = p_module_id and is_standard;
  end if;

  if src.is_standard then
    secs := coalesce(m.sections, '[]'::jsonb);
    select secs || coalesce(jsonb_agg(distinct f.section) filter (where not (secs ? f.section)), '[]'::jsonb)
      into secs from crm_fields f where f.module_id = p_module_id and not f.is_unused;
    select coalesce(jsonb_agg(jsonb_build_object('field_id', f.id, 'section', f.section,
                                                 'col', f.col, 'position', f.position)), '[]'::jsonb)
      into plc from crm_fields f where f.module_id = p_module_id and not f.is_unused;
  else
    secs := src.sections;
    plc := src.placement;
  end if;

  insert into crm_layouts (account_id, module_id, name, is_standard, sections, placement, position)
  values (m.account_id, p_module_id, p_name, false, secs, plc,
          (select coalesce(max(position), 0) + 1 from crm_layouts where module_id = p_module_id))
  returning id into new_id;

  if m.api_name = 'deals' and coalesce(array_length(p_pipelines, 1), 0) > 0 then
    insert into crm_layout_pipelines (layout_id, pipeline_id, account_id)
    select new_id, unnest(p_pipelines), m.account_id;
  end if;
  return new_id;
end $$;

-- Rename a layout and (deals) set its pipelines. p_pipelines null = leave links as they are.
create or replace function public.crm_update_layout(p_id uuid, p_name text, p_pipelines uuid[] default null)
returns void language plpgsql set search_path = public as $$
declare
  l record;
begin
  if not crm_is_admin() then raise exception 'Only admins can change layouts'; end if;
  select l2.*, m.api_name into l from crm_layouts l2 join crm_modules m on m.id = l2.module_id
   where l2.id = p_id and l2.account_id = crm_current_account_id();
  if not found then raise exception 'Layout not found'; end if;
  update crm_layouts set name = p_name where id = p_id;
  if p_pipelines is not null and l.api_name = 'deals' then
    delete from crm_layout_pipelines where layout_id = p_id and pipeline_id <> all(p_pipelines);
    insert into crm_layout_pipelines (layout_id, pipeline_id, account_id)
    select p_id, x, l.account_id from unnest(p_pipelines) x
    on conflict do nothing;
  end if;
end $$;

-- Delete a layout; its records move to p_target (default: Standard).
create or replace function public.crm_delete_layout(p_id uuid, p_target uuid default null)
returns int language plpgsql set search_path = public as $$
declare
  l record;
  tgt record;
  n int := 0;
begin
  if not crm_is_admin() then raise exception 'Only admins can delete layouts'; end if;
  select l2.*, m.table_name into l from crm_layouts l2 join crm_modules m on m.id = l2.module_id
   where l2.id = p_id and l2.account_id = crm_current_account_id();
  if not found then raise exception 'Layout not found'; end if;
  if l.is_standard then raise exception 'The Standard layout cannot be deleted'; end if;

  if p_target is null then
    select * into tgt from crm_layouts where module_id = l.module_id and is_standard;
  else
    select * into tgt from crm_layouts where id = p_target and module_id = l.module_id;
  end if;
  if not found or tgt.id = p_id then raise exception 'Choose another layout of this module for its records'; end if;

  if l.table_name in ('crm_leads', 'crm_contacts', 'crm_organizations', 'crm_deals') then
    execute format('update %I set layout_id = $1 where layout_id = $2', l.table_name)
      using (case when tgt.is_standard then null else tgt.id end), p_id;
    get diagnostics n = row_count;
  end if;
  delete from crm_layouts where id = p_id;
  return n;
end $$;

-- crm_save_layout gains p_layout_id. Standard (null) works exactly as before.
drop function if exists public.crm_save_layout(uuid, jsonb, jsonb, uuid[]);
create or replace function public.crm_save_layout(p_module_id uuid, p_sections jsonb, p_fields jsonb,
  p_deleted uuid[] default '{}'::uuid[], p_layout_id uuid default null)
returns jsonb language plpgsql set search_path = public as $$
declare
  r record;
  base text;
  api text;
  n int;
  ins int := 0;
  upd int := 0;
  del int := 0;
  v_lay uuid;          -- null = Standard layout
  v_std boolean;
  fid uuid;
  plc jsonb := '[]'::jsonb;
  std_section text;
begin
  if jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) = 0 then
    raise exception 'A layout needs at least one section';
  end if;

  if p_layout_id is not null then
    select id, is_standard into v_lay, v_std from crm_layouts where id = p_layout_id and module_id = p_module_id;
    if v_lay is null then raise exception 'Layout not found'; end if;
    if v_std then v_lay := null; end if;
  end if;

  if v_lay is null then
    update crm_modules set sections = p_sections where id = p_module_id;
    if not found then
      raise exception 'Module not found, or you are not an admin of this company';
    end if;
  elsif not crm_is_admin() then
    raise exception 'Only admins can change layouts';
  end if;
  select sections->>0 into std_section from crm_modules where id = p_module_id;

  delete from crm_fields where id = any(p_deleted) and module_id = p_module_id;
  get diagnostics del = row_count;

  for r in
    select * from jsonb_to_recordset(p_fields) as x(
      id uuid, label text, field_type text, required boolean, options jsonb,
      section text, col int, "position" int, is_unused boolean)
  loop
    if coalesce(btrim(r.label), '') = '' then
      raise exception 'Every field needs a name';
    end if;
    if r.id is not null then
      if v_lay is null then
        update crm_fields set
          label = btrim(r.label),
          required = coalesce(r.required, false),
          options = coalesce(r.options, options),
          section = r.section,
          col = coalesce(r.col, 1),
          "position" = coalesce(r."position", 0),
          is_unused = coalesce(r.is_unused, false)
        where id = r.id and module_id = p_module_id;
      else
        -- Another layout: only the field's definition is shared; placement is the layout's own.
        update crm_fields set
          label = btrim(r.label),
          required = coalesce(r.required, false),
          options = coalesce(r.options, options)
        where id = r.id and module_id = p_module_id;
      end if;
      if not found then raise exception 'Field not found in this module'; end if;
      fid := r.id;
      upd := upd + 1;
    else
      base := 'cf_' || coalesce(nullif(btrim(left(regexp_replace(lower(r.label), '[^a-z0-9]+', '_', 'g'), 40), '_'), ''), 'field');
      api := base;
      n := 1;
      while exists (select 1 from crm_fields where module_id = p_module_id and api_name = api) loop
        n := n + 1;
        api := base || '_' || n;
      end loop;
      insert into crm_fields (account_id, module_id, api_name, label, field_type, is_system, is_locked,
                              required, options, section, col, "position", is_unused)
      select m.account_id, m.id, api, btrim(r.label), r.field_type, false, false,
             coalesce(r.required, false), coalesce(r.options, '[]'::jsonb),
             case when v_lay is null then r.section else coalesce(std_section, r.section) end,
             case when v_lay is null then coalesce(r.col, 1) else 1 end,
             case when v_lay is null then coalesce(r."position", 0) else 999 end,
             -- A field added on another layout starts hidden on Standard.
             case when v_lay is null then coalesce(r.is_unused, false) else true end
      from crm_modules m where m.id = p_module_id
      returning id into fid;
      ins := ins + 1;
    end if;
    if v_lay is not null and not coalesce(r.is_unused, false) then
      plc := plc || jsonb_build_array(jsonb_build_object('field_id', fid, 'section', r.section,
                                                         'col', coalesce(r.col, 1), 'position', coalesce(r."position", 0)));
    end if;
  end loop;

  if v_lay is not null then
    update crm_layouts set sections = p_sections, placement = plc where id = v_lay;
  end if;

  return jsonb_build_object('inserted', ins, 'updated', upd, 'deleted', del);
end $$;

revoke execute on function public.crm_create_layout(uuid, text, uuid, uuid[]) from public, anon;
revoke execute on function public.crm_update_layout(uuid, text, uuid[]) from public, anon;
revoke execute on function public.crm_delete_layout(uuid, uuid) from public, anon;
revoke execute on function public.crm_save_layout(uuid, jsonb, jsonb, uuid[], uuid) from public, anon;
revoke execute on function public.crm_delete_pipeline(uuid, uuid, jsonb) from public, anon;
grant execute on function public.crm_create_layout(uuid, text, uuid, uuid[]) to authenticated;
grant execute on function public.crm_update_layout(uuid, text, uuid[]) to authenticated;
grant execute on function public.crm_delete_layout(uuid, uuid) to authenticated;
grant execute on function public.crm_save_layout(uuid, jsonb, jsonb, uuid[], uuid) to authenticated;
grant execute on function public.crm_delete_pipeline(uuid, uuid, jsonb) to authenticated;
revoke execute on function public.crm_check_layout_pipelines() from public, anon, authenticated;
revoke execute on function public.crm_modules_standard_layout() from public, anon, authenticated;
revoke execute on function public.crm_fields_drop_from_layouts() from public, anon, authenticated;

-- Friendly message for duplicate layout names (the unique index is the backstop).
create or replace function public.crm_layouts_name_check() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (select 1 from crm_layouts where module_id = new.module_id and lower(name) = lower(btrim(new.name))
             and id <> new.id) then
    raise exception 'A layout named "%" already exists', btrim(new.name);
  end if;
  return new;
end $$;
drop trigger if exists trg_crm_layouts_name on public.crm_layouts;
create trigger trg_crm_layouts_name before insert or update of name on public.crm_layouts
  for each row execute function public.crm_layouts_name_check();
