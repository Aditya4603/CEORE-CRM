-- Workflow rules (Settings -> Workflow rules): when something happens to a lead, contact,
-- company or deal, and the conditions match, do these actions, now or later.
-- * A trigger on the four tables starts the rules, so web forms, webhooks and bulk edits count too.
-- * What a rule changes never starts another rule: no loops.
-- * An error in a rule is written to its history and never blocks the save.
-- * Imports and restored records do not start rules.
-- * crm_workflow_tick() runs every 5 minutes for delayed actions and date rules.
-- Patches both import functions, so run it after crm_tags.sql and crm_import_records.sql
-- (and again if one of them is re-run).

create table if not exists public.crm_workflow_rules (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null default public.crm_current_account_id(),
  name          text not null check (btrim(name) <> '' and length(name) <= 120),
  module        text not null check (module in ('leads', 'contacts', 'organizations', 'deals')),
  trigger_type  text not null check (trigger_type in ('created', 'edited', 'created_or_edited', 'changed', 'date')),
  trigger_field text,                       -- for 'changed' and 'date'
  offset_days   int  not null default 0 check (offset_days between -365 and 365),
  at_time       time not null default '10:00', -- India time; for date fields without a time
  frequency     text not null default 'every' check (frequency in ('every', 'enter', 'once')),
  match_any     boolean not null default false,
  conditions    jsonb not null default '[]',   -- [{field, op, value, labels}], same as list filters
  actions       jsonb not null default '[]',   -- [{type, delay_hours, ...}]
  is_active     boolean not null default true,
  active_since  timestamptz not null default now(),
  turn          int not null default 0,        -- whose turn it is to get the next record
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists crm_workflow_rules_active on public.crm_workflow_rules (account_id, module) where is_active;

create table if not exists public.crm_workflow_runs (
  id           bigint generated always as identity primary key,
  account_id   uuid not null,
  rule_id      uuid not null references public.crm_workflow_rules(id) on delete cascade,
  record_id    uuid not null,
  record_label text,
  run_key      text,                        -- set when the rule may run only once for this
  done         text[] not null default '{}',
  errors       text[] not null default '{}',
  at           timestamptz not null default now()
);
create unique index if not exists crm_workflow_runs_once on public.crm_workflow_runs (rule_id, record_id, run_key) where run_key is not null;
create index if not exists crm_workflow_runs_recent on public.crm_workflow_runs (rule_id, at desc);

create table if not exists public.crm_workflow_jobs (
  id         bigint generated always as identity primary key,
  account_id uuid not null,
  rule_id    uuid not null references public.crm_workflow_rules(id) on delete cascade,
  record_id  uuid not null,
  action     jsonb not null,
  run_at     timestamptz not null
);
create index if not exists crm_workflow_jobs_due on public.crm_workflow_jobs (run_at);
create index if not exists crm_workflow_jobs_rule on public.crm_workflow_jobs (rule_id);

alter table public.crm_workflow_rules enable row level security;
alter table public.crm_workflow_runs  enable row level security;
alter table public.crm_workflow_jobs  enable row level security;
revoke all on public.crm_workflow_rules, public.crm_workflow_runs, public.crm_workflow_jobs from anon, authenticated;
grant select, delete on public.crm_workflow_rules to authenticated;
grant insert (name, module, trigger_type, trigger_field, offset_days, at_time, frequency, match_any, conditions, actions, is_active),
      update (name, module, trigger_type, trigger_field, offset_days, at_time, frequency, match_any, conditions, actions, is_active)
  on public.crm_workflow_rules to authenticated;
grant select on public.crm_workflow_runs, public.crm_workflow_jobs to authenticated;

drop policy if exists crm_workflow_rules_admin on public.crm_workflow_rules;
create policy crm_workflow_rules_admin on public.crm_workflow_rules for all to authenticated
  using (account_id = (select crm_current_account_id()) and (select crm_is_admin()))
  with check (account_id = (select crm_current_account_id()) and (select crm_is_admin()));
drop policy if exists crm_workflow_runs_admin on public.crm_workflow_runs;
create policy crm_workflow_runs_admin on public.crm_workflow_runs for select to authenticated
  using (account_id = (select crm_current_account_id()) and (select crm_is_admin()));
drop policy if exists crm_workflow_jobs_admin on public.crm_workflow_jobs;
create policy crm_workflow_jobs_admin on public.crm_workflow_jobs for select to authenticated
  using (account_id = (select crm_current_account_id()) and (select crm_is_admin()));

-- Helpers (not callable from the browser) ------------------------------------------

create or replace function public.crm_workflow_member(p_account uuid, p_user text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from crm_users where id::text = p_user and account_id = p_account)
      or exists (select 1 from company_members where member_id::text = p_user and company_account_id = p_account);
$$;

-- A module's field as {type, system}; null when it does not exist.
create or replace function public.crm_workflow_field(p_account uuid, p_module text, p_field text) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when p_field = 'tags' then '{"type":"tags","system":true}'::jsonb
              when p_field in ('created_at', 'updated_at') then '{"type":"datetime","system":true}'::jsonb
              else (select jsonb_build_object('type', f.field_type, 'system', f.is_system)
                      from crm_fields f join crm_modules m on m.id = f.module_id
                     where m.account_id = p_account and m.api_name = p_module and f.api_name = p_field) end;
$$;

-- Do the conditions match this record? Works like the list filters.
create or replace function public.crm_workflow_match(p_account uuid, p_module text, p_rec jsonb, p_conds jsonb, p_any boolean)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare c jsonb; f jsonb; v jsonb; x jsonb; t text; xt text; op text; ok boolean; d date; today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if jsonb_array_length(p_conds) = 0 then return true; end if;
  for c in select value from jsonb_array_elements(p_conds) loop
    f := crm_workflow_field(p_account, p_module, c ->> 'field');
    v := case when (f ->> 'system')::boolean then p_rec -> (c ->> 'field') else p_rec -> 'custom_fields' -> (c ->> 'field') end;
    t := v #>> '{}'; x := c -> 'value'; xt := x #>> '{}'; op := c ->> 'op';
    if t is null or btrim(t) in ('', '[]') then t := null; v := null; end if;
    begin
      ok := case
        when f is null     then false
        when op = 'null'   then t is null
        when op = 'nnull'  then t is not null
        when op = 'true'   then coalesce(t, 'false') = 'true'
        when op = 'false'  then coalesce(t, 'false') <> 'true'
        when op = 'nin'    then case when jsonb_typeof(v) = 'array' then not v ?| array(select jsonb_array_elements_text(x)) else t is null or not x ? t end
        when op = 'ncontains' then t is null or strpos(lower(t), lower(xt)) = 0
        when t is null     then false
        when op = 'in'     then case when jsonb_typeof(v) = 'array' then v ?| array(select jsonb_array_elements_text(x)) else x ? t end
        when op = 'all'    then v ?& array(select jsonb_array_elements_text(x))
        when op = 'contains'   then strpos(lower(t), lower(xt)) > 0
        when op = 'startswith' then starts_with(lower(t), lower(xt))
        when f ->> 'type' in ('number', 'decimal', 'currency', 'percent') then
          case op when 'eq' then t::numeric = xt::numeric when 'gt' then t::numeric > xt::numeric when 'lt' then t::numeric < xt::numeric
                  when 'between' then t::numeric between (x ->> 0)::numeric and (x ->> 1)::numeric end
        when op = 'eq' then lower(btrim(t)) = lower(btrim(xt))
      end;
      if ok is null and f ->> 'type' in ('date', 'datetime') then
        d := case when f ->> 'type' = 'date' then t::date else (t::timestamptz at time zone 'Asia/Kolkata')::date end;
        ok := case op when 'today' then d = today when 'last_n' then d between today - xt::int and today
                      when 'lt' then d < xt::date when 'gt' then d > xt::date
                      when 'between' then d between (x ->> 0)::date and (x ->> 1)::date end;
      end if;
    exception when others then ok := false; -- a value that is not a number or date
    end;
    ok := coalesce(ok, false);
    if ok and p_any then return true; end if;
    if not ok and not p_any then return false; end if;
  end loop;
  return not p_any;
end $$;

create or replace function public.crm_workflow_label(p_rec jsonb) returns text language sql immutable set search_path = public as $$
  select left(coalesce(nullif(btrim(concat_ws(' ', p_rec ->> 'first_name', p_rec ->> 'last_name')), ''), p_rec ->> 'name', p_rec ->> 'company_name', ''), 200);
$$;

create or replace function public.crm_workflow_record(p_account uuid, p_module text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  execute format('select to_jsonb(t) from %I t where id = $1 and account_id = $2', 'crm_' || p_module) into r using p_id, p_account;
  return r;
end $$;

-- Does one action and says what was done. Raises an error if it can't.
create or replace function public.crm_workflow_do(p_rule crm_workflow_rules, p_id uuid, a jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare rec jsonb := crm_workflow_record(p_rule.account_id, p_rule.module, p_id); tbl text := 'crm_' || p_rule.module;
        f jsonb; fld text := a ->> 'field'; who uuid; ids uuid[]; n int; due timestamptz;
begin
  if rec is null then raise exception 'The record was deleted'; end if;
  case a ->> 'type'
  when 'update_field' then
    f := crm_workflow_field(p_rule.account_id, p_rule.module, fld);
    if f is null then raise exception 'The field "%" no longer exists', fld; end if;
    if (f ->> 'system')::boolean then
      execute format('update %1$I set %2$I = (jsonb_populate_record(null::%1$I, $1)).%2$I where id = $2', tbl, fld)
        using jsonb_build_object(fld, a -> 'value'), p_id;
    else
      execute format('update %I set custom_fields = custom_fields || $1 where id = $2', tbl) using jsonb_build_object(fld, a -> 'value'), p_id;
    end if;
    return 'Changed ' || coalesce(a ->> 'label', fld);
  when 'assign' then
    select array_agg(u::uuid order by i) into ids from jsonb_array_elements_text(a -> 'users') with ordinality x(u, i)
     where crm_workflow_member(p_rule.account_id, u);
    n := coalesce(cardinality(ids), 0);
    if n = 0 then raise exception 'Nobody chosen in this rule is in your company any more'; end if;
    if n = 1 then who := ids[1];
    else
      update crm_workflow_rules set turn = turn + 1 where id = p_rule.id returning ids[(turn - 1) % n + 1] into who;
    end if;
    execute format('update %I set owner_id = $1 where id = $2', tbl) using who, p_id;
    return 'Assigned to ' || coalesce((select coalesce(name, email) from crm_users where id = who), 'a user');
  when 'create_activity' then
    if coalesce(a ->> 'owner', 'record') <> 'record' then
      if not crm_workflow_member(p_rule.account_id, a ->> 'owner') then raise exception 'The person for the follow-up is not in your company any more'; end if;
      who := (a ->> 'owner')::uuid;
    else
      who := coalesce((rec ->> 'owner_id')::uuid, p_rule.created_by);
    end if;
    n := (a ->> 'due_value')::int;
    due := case when a ->> 'due_unit' = 'hours' then now() + make_interval(hours => n)
                else ((now() at time zone 'Asia/Kolkata')::date + n + time '10:00') at time zone 'Asia/Kolkata' end;
    insert into crm_activities (account_id, type, subject, description, due_date, owner_id, lead_id, contact_id, organization_id, deal_id)
    values (p_rule.account_id, a ->> 'kind', left(replace(a ->> 'subject', '{name}', crm_workflow_label(rec)), 200), nullif(btrim(a ->> 'note'), ''), due, who,
            case when p_rule.module = 'leads' then p_id end,
            case p_rule.module when 'contacts' then p_id when 'deals' then (rec ->> 'primary_contact_id')::uuid end,
            case p_rule.module when 'organizations' then p_id when 'leads' then null else (rec ->> 'organization_id')::uuid end,
            case when p_rule.module = 'deals' then p_id end);
    return 'Created a follow-up';
  when 'add_tags' then
    execute format('update %I set tags = tags || $1 where id = $2', tbl) using array(select jsonb_array_elements_text(a -> 'tags')), p_id;
    return 'Added tags: ' || (select string_agg(t, ', ') from jsonb_array_elements_text(a -> 'tags') t);
  end case;
end $$;

-- Runs a rule's actions for one record: now, or as a job for later.
create or replace function public.crm_workflow_run(p_rule crm_workflow_rules, p_rec jsonb, p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare a jsonb; v_run bigint; v_done text[] := '{}'; v_err text[] := '{}'; v_id uuid := (p_rec ->> 'id')::uuid; h int;
        prev text := coalesce(current_setting('crm.workflow', true), '');
begin
  insert into crm_workflow_runs (account_id, rule_id, record_id, record_label, run_key)
  values (p_rule.account_id, p_rule.id, v_id, crm_workflow_label(p_rec), p_key)
  on conflict (rule_id, record_id, run_key) where run_key is not null do nothing returning id into v_run;
  if v_run is null then return; end if;  -- already ran for this record
  perform set_config('crm.workflow', 'off', true);
  for a in select value from jsonb_array_elements(p_rule.actions) loop
    h := coalesce((a ->> 'delay_hours')::int, 0);
    begin
      if h > 0 then
        insert into crm_workflow_jobs (account_id, rule_id, record_id, action, run_at)
        values (p_rule.account_id, p_rule.id, v_id, a, now() + make_interval(hours => h));
        v_done := v_done || ('Planned for later (' || case when h % 24 = 0 then h / 24 || ' days' else h || ' hours' end || ')');
      else
        v_done := v_done || crm_workflow_do(p_rule, v_id, a);
      end if;
    exception when others then v_err := v_err || left(sqlerrm, 300);
    end;
  end loop;
  perform set_config('crm.workflow', prev, true);
  update crm_workflow_runs set done = v_done, errors = v_err where id = v_run;
end $$;

-- Starts the rules when a record is added or edited ----------------------------------
create or replace function public.crm_workflow_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare r crm_workflow_rules; n jsonb; o jsonb; m text := substr(tg_table_name, 5); f jsonb; path text[];
begin
  if current_setting('crm.workflow', true) = 'off'
     or (tg_op = 'INSERT' and current_setting('crm.audit_action', true) = 'restore')
     or not exists (select 1 from crm_workflow_rules where account_id = new.account_id and module = m and is_active and trigger_type <> 'date') then
    return null;
  end if;
  n := to_jsonb(new);
  if tg_op = 'UPDATE' then
    o := to_jsonb(old);
    -- Dates the CRM keeps by itself are not an edit.
    if o - 'updated_at' - 'next_follow_up_at' = n - 'updated_at' - 'next_follow_up_at' then return null; end if;
  end if;
  for r in select * from crm_workflow_rules where account_id = new.account_id and module = m and is_active and trigger_type <> 'date' order by created_at, id loop
    begin
      if (tg_op = 'INSERT' and r.trigger_type not in ('created', 'created_or_edited')) or (tg_op = 'UPDATE' and r.trigger_type = 'created') then continue; end if;
      if r.trigger_type = 'changed' then
        f := crm_workflow_field(r.account_id, m, r.trigger_field);
        path := case when (f ->> 'system')::boolean then array[r.trigger_field] else array['custom_fields', r.trigger_field] end;
        if coalesce(nullif(n #> path, 'null'), '""') = coalesce(nullif(o #> path, 'null'), '""') then continue; end if;
      end if;
      if not crm_workflow_match(r.account_id, m, n, r.conditions, r.match_any) then continue; end if;
      -- "When it starts to match": skip if it matched before this edit too.
      if tg_op = 'UPDATE' and r.frequency = 'enter' and jsonb_array_length(r.conditions) > 0
         and crm_workflow_match(r.account_id, m, o, r.conditions, r.match_any) then continue; end if;
      perform crm_workflow_run(r, n, case when r.frequency = 'once' then 'once' end);
    exception when others then
      insert into crm_workflow_runs (account_id, rule_id, record_id, record_label, errors)
      values (r.account_id, r.id, new.id, crm_workflow_label(n), array[left(sqlerrm, 300)]);
    end;
  end loop;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['crm_leads', 'crm_contacts', 'crm_organizations', 'crm_deals'] loop
    execute format('drop trigger if exists trg_%s_workflow on public.%I', t, t);
    execute format('create trigger trg_%s_workflow after insert or update on public.%I for each row execute function public.crm_workflow_trigger()', t, t);
  end loop;
end $$;

-- Every 5 minutes: delayed actions and date rules --------------------------------------
create or replace function public.crm_workflow_tick() returns void
language plpgsql security definer set search_path = public as $$
declare j crm_workflow_jobs; r crm_workflow_rules; rec jsonb; f jsonb; val text; due text; row_ record; msg text;
begin
  if not pg_try_advisory_xact_lock(hashtext('crm_workflow_tick')) then return; end if;
  perform set_config('crm.workflow', 'off', true);

  for j in select * from crm_workflow_jobs where run_at <= now() order by run_at limit 500 for update skip locked loop
    delete from crm_workflow_jobs where id = j.id;
    select * into r from crm_workflow_rules where id = j.rule_id;
    rec := crm_workflow_record(j.account_id, r.module, j.record_id);
    if not r.is_active or rec is null then continue; end if;
    begin
      msg := 'Skipped: the conditions no longer match';
      if crm_workflow_match(r.account_id, r.module, rec, r.conditions, r.match_any) then msg := crm_workflow_do(r, j.record_id, j.action); end if;
      insert into crm_workflow_runs (account_id, rule_id, record_id, record_label, done) values (r.account_id, r.id, j.record_id, crm_workflow_label(rec), array[msg]);
    exception when others then
      insert into crm_workflow_runs (account_id, rule_id, record_id, record_label, errors) values (r.account_id, r.id, j.record_id, crm_workflow_label(rec), array[left(sqlerrm, 300)]);
    end;
  end loop;

  for r in select * from crm_workflow_rules where is_active and trigger_type = 'date' order by created_at loop
    begin
      f := crm_workflow_field(r.account_id, r.module, r.trigger_field);
      if f is null then continue; end if;
      val := case when (f ->> 'system')::boolean then format('t.%I::text', r.trigger_field) else format('t.custom_fields ->> %L', r.trigger_field) end;
      due := case when f ->> 'type' = 'date' then '((v::date + $2 + $3) at time zone ''Asia/Kolkata'')' else '(v::timestamptz + make_interval(days => $2))' end;
      -- Due in the last day, and not before the rule was switched on.
      for row_ in execute format(
        'select x.rec, x.v from (select to_jsonb(t) as rec, t.id, %s as v from %I t where t.account_id = $1) x
          where case when pg_input_is_valid(x.v, ''timestamptz'') then %s > greatest(now() - interval ''1 day'', $4) and %s <= now() else false end
            and not exists (select 1 from crm_workflow_runs u where u.rule_id = $5 and u.record_id = x.id and u.run_key = ''date:'' || x.v)
          limit 500', val, 'crm_' || r.module, due, due)
        using r.account_id, r.offset_days, r.at_time, r.active_since, r.id
      loop
        if crm_workflow_match(r.account_id, r.module, row_.rec, r.conditions, r.match_any) then
          perform crm_workflow_run(r, row_.rec, 'date:' || row_.v);
        end if;
      end loop;
    exception when others then raise warning 'workflow rule %: %', r.id, sqlerrm;
    end;
  end loop;

  delete from crm_workflow_runs where run_key is null and at < now() - interval '90 days';
end $$;

-- Checks a rule when it is saved -------------------------------------------------------
create or replace function public.crm_workflow_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare x jsonb; f jsonb; v text; h text;
begin
  new.name := btrim(new.name); new.updated_at := now();
  if jsonb_typeof(new.conditions) <> 'array' or jsonb_typeof(new.actions) <> 'array' then raise exception 'The rule is not complete'; end if;
  if jsonb_array_length(new.conditions) > 20 or jsonb_array_length(new.actions) > 10 or pg_column_size(new.conditions) + pg_column_size(new.actions) > 30000 then
    raise exception 'A rule can have up to 20 conditions and 10 actions'; end if;
  if jsonb_array_length(new.actions) = 0 then raise exception 'Add at least one action'; end if;
  if tg_op = 'INSERT' and (select count(*) from crm_workflow_rules where account_id = new.account_id) >= 50 then raise exception 'A company can have up to 50 workflow rules'; end if;
  if new.trigger_type in ('changed', 'date') then
    f := crm_workflow_field(new.account_id, new.module, new.trigger_field);
    if f is null or (new.trigger_type = 'date' and f ->> 'type' not in ('date', 'datetime')) then raise exception 'Choose the field that starts this rule'; end if;
  else
    new.trigger_field := null;
  end if;
  for x in select value from jsonb_array_elements(new.conditions) loop
    if crm_workflow_field(new.account_id, new.module, x ->> 'field') is null or coalesce(x ->> 'op', '') = '' then raise exception 'A condition is not complete'; end if;
    if x ->> 'op' in ('in', 'nin', 'all') and jsonb_typeof(x -> 'value') is distinct from 'array' then raise exception 'A condition is not complete'; end if;
  end loop;
  for x in select value from jsonb_array_elements(new.actions) loop
    h := coalesce(x ->> 'delay_hours', '0');
    if h !~ '^\d{1,4}$' or h::int > 8760 then raise exception 'An action can wait at most one year'; end if;
    case x ->> 'type'
    when 'update_field' then
      f := crm_workflow_field(new.account_id, new.module, x ->> 'field');
      if f is null or f ->> 'type' in ('lookup', 'pipeline', 'tags') or x ->> 'field' in ('owner_id', 'next_follow_up_at', 'created_at', 'updated_at')
         or (new.module = 'deals' and x ->> 'field' = 'status') then raise exception 'Choose a field that a rule can change'; end if;
      if new.module = 'leads' and x ->> 'field' = 'status' and x ->> 'value' = 'converted' then raise exception 'A rule can''t convert a lead'; end if;
      if f ->> 'type' = 'user' and x ->> 'value' is not null and not crm_workflow_member(new.account_id, x ->> 'value') then raise exception 'Choose a user of your company'; end if;
    when 'assign' then
      if jsonb_typeof(x -> 'users') is distinct from 'array' or jsonb_array_length(x -> 'users') not between 1 and 50 then raise exception 'Choose who gets the record'; end if;
      for v in select jsonb_array_elements_text(x -> 'users') loop
        if not crm_workflow_member(new.account_id, v) then raise exception 'Choose users of your company'; end if;
      end loop;
    when 'create_activity' then
      if coalesce(btrim(x ->> 'subject'), '') = '' then raise exception 'Give the follow-up a subject'; end if;
      if coalesce(x ->> 'kind', '') not in ('call', 'meeting', 'email', 'task') then raise exception 'Choose the type of follow-up'; end if;
      if coalesce(x ->> 'due_unit', '') not in ('hours', 'days') or coalesce(x ->> 'due_value', '') !~ '^\d{1,3}$' then raise exception 'Choose when the follow-up is due'; end if;
      if coalesce(x ->> 'owner', 'record') <> 'record' and not crm_workflow_member(new.account_id, x ->> 'owner') then raise exception 'Choose a user of your company'; end if;
    when 'add_tags' then
      if jsonb_typeof(x -> 'tags') is distinct from 'array' or jsonb_array_length(x -> 'tags') not between 1 and 20 then raise exception 'Choose at least one tag'; end if;
    else raise exception 'Unknown action';
    end case;
  end loop;
  -- A date rule never looks back to before it was switched on or changed.
  if tg_op = 'INSERT' or (new.is_active and not old.is_active) or (new.trigger_field, new.offset_days, new.at_time) is distinct from (old.trigger_field, old.offset_days, old.at_time) then
    new.active_since := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_crm_workflow_check on public.crm_workflow_rules;
create trigger trg_crm_workflow_check
  before insert or update of name, module, trigger_type, trigger_field, offset_days, at_time, frequency, match_any, conditions, actions, is_active
  on public.crm_workflow_rules for each row execute function public.crm_workflow_check();

-- Numbers for the rule list.
create or replace function public.crm_workflow_stats()
returns table (rule_id uuid, runs bigint, failed bigint, waiting bigint, last_at timestamptz)
language sql stable security invoker set search_path = public as $$
  select r.id, u.runs, u.failed, (select count(*) from crm_workflow_jobs j where j.rule_id = r.id), u.last_at
    from crm_workflow_rules r
   cross join lateral (select count(*) runs, count(*) filter (where errors <> '{}') failed, max(at) last_at from crm_workflow_runs x where x.rule_id = r.id) u;
$$;

revoke execute on function public.crm_workflow_member(uuid, text), public.crm_workflow_field(uuid, text, text),
  public.crm_workflow_match(uuid, text, jsonb, jsonb, boolean), public.crm_workflow_label(jsonb), public.crm_workflow_record(uuid, text, uuid),
  public.crm_workflow_do(crm_workflow_rules, uuid, jsonb), public.crm_workflow_run(crm_workflow_rules, jsonb, text), public.crm_workflow_trigger(),
  public.crm_workflow_tick(), public.crm_workflow_check() from public, anon, authenticated;
revoke execute on function public.crm_workflow_stats() from public, anon;
grant execute on function public.crm_workflow_stats() to authenticated;

-- Imports do not start rules.
do $$
declare fn regprocedure; d text;
begin
  foreach fn in array array['public.crm_import_leads(jsonb)', 'public.crm_import_records(text,jsonb)']::regprocedure[] loop
    d := pg_get_functiondef(fn);
    if d like '%crm.workflow%' then continue; end if;
    if d !~ '\nbegin\r?\n' then raise exception '%: start not found', fn; end if;
    execute regexp_replace(d, '\nbegin\r?\n', E'\nbegin\n  perform set_config(''crm.workflow'', ''off'', true);\n');
  end loop;
end $$;

notify pgrst, 'reload schema';

-- Timer ---------------------------------------------------------------------------------
create extension if not exists pg_cron;
select cron.schedule('crm-workflow-tick', '*/5 * * * *',
  $$select public.crm_workflow_tick(); delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
