-- Pipelines step 2a: rules the database enforces (so no screen, import, webhook
-- or other app can leave deals/pipelines inconsistent) + RPCs for Settings.
--
-- Rules
--  * A deal's status is always its stage's kind (open/won/lost); closed_at is
--    set when it becomes won/lost and cleared when it reopens.
--  * New deal without a stage -> first open stage of its pipeline.
--  * Probability follows the stage on create and on stage change, unless the
--    same update sets probability itself.
--  * A stage's internal value / pipeline can't change (deals point at it);
--    rename = label. Changing a stage's kind re-syncs its deals' status.
--  * Every pipeline keeps >= 1 open, >= 1 won and >= 1 lost stage.
--  * Every company keeps exactly one default pipeline.

-- 1. Deals ---------------------------------------------------------------------
alter table public.crm_deals alter column stage drop default;
alter table public.crm_deals alter column probability drop default;

create or replace function public.crm_deals_pipeline_guard()
returns trigger language plpgsql as $$
declare
  s record;
  stage_changed boolean;
begin
  if new.pipeline_id is null then
    select id into new.pipeline_id from crm_pipelines where account_id = new.account_id and is_default;
    if new.pipeline_id is null then
      perform crm_seed_account(new.account_id);
      select id into new.pipeline_id from crm_pipelines where account_id = new.account_id and is_default;
    end if;
  end if;
  if not exists (select 1 from crm_pipelines where id = new.pipeline_id and account_id = new.account_id) then
    raise exception 'Pipeline does not belong to this company';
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
end;
$$;

drop trigger if exists trg_crm_deals_pipeline on public.crm_deals;
create trigger trg_crm_deals_pipeline before insert or update on public.crm_deals
  for each row execute function public.crm_deals_pipeline_guard();

-- 2. Stages ----------------------------------------------------------------------
create or replace function public.crm_pipeline_stages_guard()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.value <> old.value or new.pipeline_id <> old.pipeline_id or new.account_id <> old.account_id then
      raise exception 'A stage''s internal value and pipeline cannot change (rename it instead)';
    end if;
    return new;
  end if;
  if exists (select 1 from crm_deals where pipeline_id = old.pipeline_id and stage = old.value) then
    raise exception 'Stage "%" has deals — move them to another stage first', old.label;
  end if;
  return old;
end;
$$;

drop trigger if exists trg_crm_pipeline_stages_guard on public.crm_pipeline_stages;
create trigger trg_crm_pipeline_stages_guard before update or delete on public.crm_pipeline_stages
  for each row execute function public.crm_pipeline_stages_guard();

-- Kind changed (e.g. Open -> Won): re-sync the deals in that stage.
create or replace function public.crm_pipeline_stages_kind_sync()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update crm_deals set status = new.kind
   where pipeline_id = new.pipeline_id and stage = new.value and status is distinct from new.kind;
  return null;
end;
$$;
revoke all on function public.crm_pipeline_stages_kind_sync() from public, anon, authenticated;

drop trigger if exists trg_crm_pipeline_stages_kind_sync on public.crm_pipeline_stages;
create trigger trg_crm_pipeline_stages_kind_sync after update of kind on public.crm_pipeline_stages
  for each row when (new.kind is distinct from old.kind)
  execute function public.crm_pipeline_stages_kind_sync();

-- 3. Pipeline shape + one default, checked at commit -----------------------------
create or replace function public.crm_check_pipeline_shape()
returns trigger language plpgsql as $$
declare
  p uuid := coalesce(new.pipeline_id, old.pipeline_id);
  pname text;
begin
  select name into pname from crm_pipelines where id = p;
  if pname is null then return null; end if;           -- pipeline deleted
  if not exists (select 1 from crm_pipeline_stages where pipeline_id = p and kind = 'open') then
    raise exception 'Pipeline "%" needs at least one open stage', pname;
  end if;
  if not exists (select 1 from crm_pipeline_stages where pipeline_id = p and kind = 'won') then
    raise exception 'Pipeline "%" needs a Won stage', pname;
  end if;
  if not exists (select 1 from crm_pipeline_stages where pipeline_id = p and kind = 'lost') then
    raise exception 'Pipeline "%" needs a Lost stage', pname;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_crm_stages_shape on public.crm_pipeline_stages;
create constraint trigger trg_crm_stages_shape after insert or update or delete on public.crm_pipeline_stages
  deferrable initially deferred for each row execute function public.crm_check_pipeline_shape();

create or replace function public.crm_check_pipeline_defaults()
returns trigger language plpgsql as $$
declare
  acc uuid := coalesce(new.account_id, old.account_id);
  pid uuid := coalesce(new.id, old.id);
  n int;
begin
  if tg_op = 'INSERT' and not exists (select 1 from crm_pipeline_stages where pipeline_id = pid) then
    raise exception 'Pipeline "%" needs stages', new.name;
  end if;
  if exists (select 1 from crm_pipelines where account_id = acc) then
    select count(*) into n from crm_pipelines where account_id = acc and is_default;
    if n <> 1 then
      raise exception 'Exactly one pipeline must be the default';
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_crm_pipelines_defaults on public.crm_pipelines;
create constraint trigger trg_crm_pipelines_defaults after insert or update or delete on public.crm_pipelines
  deferrable initially deferred for each row execute function public.crm_check_pipeline_defaults();

-- 4. RPCs for Settings → Pipelines (security invoker: RLS = admins only) -------
create or replace function public.crm_save_pipeline(
  p_id uuid, p_name text, p_stages jsonb, p_make_default boolean default false
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  acc uuid := crm_current_account_id();
  pid uuid := p_id;
  r record;
  i int := 0;
  base text;
  v text;
  n int;
  keep uuid[];
begin
  if coalesce(btrim(p_name), '') = '' then raise exception 'Give the pipeline a name'; end if;
  if jsonb_typeof(p_stages) <> 'array' or jsonb_array_length(p_stages) = 0 then
    raise exception 'A pipeline needs stages';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_stages) e
    group by lower(btrim(e->>'label')) having count(*) > 1
  ) then raise exception 'Two stages have the same name'; end if;
  if exists (select 1 from jsonb_array_elements(p_stages) e where coalesce(btrim(e->>'label'), '') = '') then
    raise exception 'Every stage needs a name';
  end if;
  if exists (select 1 from crm_pipelines where account_id = acc and lower(name) = lower(btrim(p_name))
             and id is distinct from pid) then
    raise exception 'A pipeline called "%" already exists', btrim(p_name);
  end if;

  if pid is null then
    insert into crm_pipelines (account_id, name, is_default, position)
    values (acc, btrim(p_name), false, coalesce((select max(position) + 1 from crm_pipelines where account_id = acc), 0))
    returning id into pid;
  else
    update crm_pipelines set name = btrim(p_name) where id = pid;
    if not found then raise exception 'Pipeline not found, or you are not an admin'; end if;
  end if;

  select array_agg((e->>'id')::uuid) into keep
    from jsonb_array_elements(p_stages) e where e->>'id' is not null;
  delete from crm_pipeline_stages where pipeline_id = pid and not (id = any(coalesce(keep, '{}')));

  for r in select * from jsonb_to_recordset(p_stages) as x(id uuid, label text, probability int, kind text) loop
    i := i + 1;
    if r.kind not in ('open', 'won', 'lost') then raise exception 'Unknown stage type "%"', r.kind; end if;
    if r.id is not null then
      update crm_pipeline_stages set label = btrim(r.label), probability = coalesce(r.probability, 0),
             kind = r.kind, position = i
       where id = r.id and pipeline_id = pid;
      if not found then raise exception 'Stage not found in this pipeline'; end if;
    else
      base := coalesce(nullif(btrim(left(regexp_replace(lower(r.label), '[^a-z0-9]+', '_', 'g'), 40), '_'), ''), 'stage');
      v := base; n := 1;
      while exists (select 1 from crm_pipeline_stages where pipeline_id = pid and value = v) loop
        n := n + 1; v := base || '_' || n;
      end loop;
      insert into crm_pipeline_stages (account_id, pipeline_id, value, label, probability, kind, position)
      values (acc, pid, v, btrim(r.label), coalesce(r.probability, 0), r.kind, i);
    end if;
  end loop;

  if p_make_default then
    update crm_pipelines set is_default = false where account_id = acc and is_default and id <> pid;
    update crm_pipelines set is_default = true where id = pid;
  end if;
  return pid;
end;
$$;

-- Move every deal in one stage to another stage of the same pipeline.
create or replace function public.crm_move_stage_deals(p_pipeline uuid, p_from text, p_to text)
returns int language plpgsql security invoker set search_path = public as $$
declare n int;
begin
  if not crm_is_admin() then raise exception 'Only admins can move deals between stages here'; end if;
  update crm_deals set stage = p_to where pipeline_id = p_pipeline and stage = p_from;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Delete a pipeline; its deals move to p_target using p_map {old_stage: new_stage}.
create or replace function public.crm_delete_pipeline(p_id uuid, p_target uuid default null, p_map jsonb default '{}')
returns int language plpgsql security invoker set search_path = public as $$
declare
  st text;
  n int := 0;
begin
  if not crm_is_admin() then raise exception 'Only admins can delete pipelines'; end if;
  if exists (select 1 from crm_pipelines where id = p_id and is_default) then
    raise exception 'The default pipeline cannot be deleted — make another pipeline the default first';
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
end;
$$;

revoke all on function public.crm_save_pipeline(uuid, text, jsonb, boolean) from public, anon;
revoke all on function public.crm_move_stage_deals(uuid, text, text) from public, anon;
revoke all on function public.crm_delete_pipeline(uuid, uuid, jsonb) from public, anon;
grant execute on function public.crm_save_pipeline(uuid, text, jsonb, boolean) to authenticated;
grant execute on function public.crm_move_stage_deals(uuid, text, text) to authenticated;
grant execute on function public.crm_delete_pipeline(uuid, uuid, jsonb) to authenticated;

-- 5. Update (v2b): crm_save_pipeline gains p_moves so removing a stage that has
--    deals moves them in the same transaction. Replaces the version above.
drop function if exists public.crm_save_pipeline(uuid, text, jsonb, boolean);

create or replace function public.crm_save_pipeline(
  p_id uuid, p_name text, p_stages jsonb, p_make_default boolean default false, p_moves jsonb default '{}'
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  acc uuid := crm_current_account_id();
  pid uuid := p_id;
  r record;
  i int := 0;
  base text;
  v text;
  n int;
  keep uuid[] := '{}';
  sid uuid;
  mv record;
  target text;
begin
  if not crm_is_admin() then raise exception 'Only admins can change pipelines'; end if;
  if coalesce(btrim(p_name), '') = '' then raise exception 'Give the pipeline a name'; end if;
  if jsonb_typeof(p_stages) <> 'array' or jsonb_array_length(p_stages) = 0 then
    raise exception 'A pipeline needs stages';
  end if;
  if exists (select 1 from jsonb_array_elements(p_stages) e where coalesce(btrim(e->>'label'), '') = '') then
    raise exception 'Every stage needs a name';
  end if;
  if exists (select 1 from jsonb_array_elements(p_stages) e group by lower(btrim(e->>'label')) having count(*) > 1) then
    raise exception 'Two stages have the same name';
  end if;
  if exists (select 1 from crm_pipelines where account_id = acc and lower(name) = lower(btrim(p_name))
             and id is distinct from pid) then
    raise exception 'A pipeline called "%" already exists', btrim(p_name);
  end if;

  if pid is null then
    insert into crm_pipelines (account_id, name, is_default, position)
    values (acc, btrim(p_name), false, coalesce((select max(position) + 1 from crm_pipelines where account_id = acc), 0))
    returning id into pid;
  else
    update crm_pipelines set name = btrim(p_name) where id = pid and account_id = acc;
    if not found then raise exception 'Pipeline not found, or you are not an admin'; end if;
  end if;

  -- 1. add / update stages
  for r in select * from jsonb_to_recordset(p_stages) as x(id uuid, label text, probability int, kind text) loop
    i := i + 1;
    if r.kind is null or r.kind not in ('open', 'won', 'lost') then raise exception 'Unknown stage type "%"', r.kind; end if;
    if r.probability is not null and (r.probability < 0 or r.probability > 100) then
      raise exception 'Probability must be between 0 and 100';
    end if;
    if r.id is not null then
      update crm_pipeline_stages set label = btrim(r.label), probability = coalesce(r.probability, 0),
             kind = r.kind, position = i
       where id = r.id and pipeline_id = pid
       returning id into sid;
      if sid is null then raise exception 'Stage not found in this pipeline'; end if;
    else
      base := coalesce(nullif(btrim(left(regexp_replace(lower(r.label), '[^a-z0-9]+', '_', 'g'), 40), '_'), ''), 'stage');
      v := base; n := 1;
      while exists (select 1 from crm_pipeline_stages where pipeline_id = pid and value = v) loop
        n := n + 1; v := base || '_' || n;
      end loop;
      insert into crm_pipeline_stages (account_id, pipeline_id, value, label, probability, kind, position)
      values (acc, pid, v, btrim(r.label), coalesce(r.probability, 0), r.kind, i)
      returning id into sid;
    end if;
    keep := keep || sid;
    sid := null;
  end loop;

  -- 2. move deals out of stages being removed: p_moves = {old_value: "target stage label"}
  for mv in select key, value #>> '{}' as lbl from jsonb_each(coalesce(p_moves, '{}')) loop
    select value into target from crm_pipeline_stages
     where pipeline_id = pid and id = any(keep) and lower(label) = lower(btrim(mv.lbl));
    if target is null then raise exception 'Stage "%" to move deals to was not found', mv.lbl; end if;
    update crm_deals set stage = target where pipeline_id = pid and stage = mv.key;
    target := null;
  end loop;

  -- 3. remove stages no longer listed (refused if deals are still in them)
  delete from crm_pipeline_stages where pipeline_id = pid and not (id = any(keep));

  if p_make_default then
    update crm_pipelines set is_default = false where account_id = acc and is_default and id <> pid;
    update crm_pipelines set is_default = true where id = pid;
  end if;
  return pid;
end;
$$;

create or replace function public.crm_pipeline_stage_counts()
returns table (pipeline_id uuid, stage text, deals bigint)
language sql stable security invoker set search_path = public as $$
  select d.pipeline_id, d.stage, count(*) from crm_deals d
   where d.account_id = crm_current_account_id()
   group by 1, 2;
$$;

create or replace function public.crm_set_default_pipeline(p_id uuid)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if not crm_is_admin() then raise exception 'Only admins can change pipelines'; end if;
  if not exists (select 1 from crm_pipelines where id = p_id and account_id = crm_current_account_id()) then
    raise exception 'Pipeline not found';
  end if;
  update crm_pipelines set is_default = false where account_id = crm_current_account_id() and is_default and id <> p_id;
  update crm_pipelines set is_default = true where id = p_id;
end;
$$;

revoke all on function public.crm_save_pipeline(uuid, text, jsonb, boolean, jsonb) from public, anon;
revoke all on function public.crm_pipeline_stage_counts() from public, anon;
revoke all on function public.crm_set_default_pipeline(uuid) from public, anon;
grant execute on function public.crm_save_pipeline(uuid, text, jsonb, boolean, jsonb) to authenticated;
grant execute on function public.crm_pipeline_stage_counts() to authenticated;
grant execute on function public.crm_set_default_pipeline(uuid) to authenticated;