-- Follow-ups on leads.
-- * crm_activities.lead_id links a call / meeting / task to a lead.
-- * crm_leads.next_follow_up_at = earliest open activity of the lead with a due
--   date. Kept by a trigger, shown as a built-in "Next Follow-up" field, so it
--   works as a list column, filter, sort and export.
-- Patches crm_seed_account and crm_audit, so run it after crm_builder_step1 /
-- crm_audit_log (and again if one of them is re-run).
-- Applied live as migration "crm_lead_follow_ups".

alter table public.crm_activities
  add column if not exists lead_id uuid references public.crm_leads(id) on delete cascade;
create index if not exists idx_crm_act_lead on public.crm_activities (lead_id) where lead_id is not null;
create index if not exists idx_crm_act_owner_open on public.crm_activities (owner_id, due_date) where not done;

alter table public.crm_leads add column if not exists next_follow_up_at timestamptz;

-- An activity may only point at a lead of its own company.
create or replace function public.crm_activities_lead_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.lead_id is not null and not exists (
    select 1 from crm_leads where id = new.lead_id and account_id = new.account_id
  ) then
    raise exception 'Lead not found in your company';
  end if;
  return new;
end $$;

drop trigger if exists trg_crm_act_lead_guard on public.crm_activities;
create trigger trg_crm_act_lead_guard
  before insert or update of lead_id, account_id on public.crm_activities
  for each row execute function public.crm_activities_lead_guard();

-- Recompute the lead's next follow-up whenever one of its activities changes.
create or replace function public.crm_activities_next_follow_up()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  ids uuid[] := array_remove(array[
    case when tg_op <> 'INSERT' then old.lead_id end,
    case when tg_op <> 'DELETE' then new.lead_id end], null);
begin
  if cardinality(ids) > 0 then
    update crm_leads l
       set next_follow_up_at = (
         select min(a.due_date) from crm_activities a
          where a.lead_id = l.id and not a.done and a.due_date is not null)
     where l.id = any(ids);
  end if;
  return null;
end $$;

drop trigger if exists trg_crm_act_next_follow_up on public.crm_activities;
create trigger trg_crm_act_next_follow_up
  after insert or delete or update of lead_id, due_date, done on public.crm_activities
  for each row execute function public.crm_activities_next_follow_up();

-- A lead that is (re)created has no activities yet (a restored lead's were
-- deleted with it), so it cannot carry an old follow-up date.
create or replace function public.crm_leads_clear_follow_up()
returns trigger language plpgsql set search_path = public as $$
begin
  new.next_follow_up_at := null;
  return new;
end $$;

drop trigger if exists trg_crm_leads_clear_follow_up on public.crm_leads;
create trigger trg_crm_leads_clear_follow_up
  before insert on public.crm_leads
  for each row execute function public.crm_leads_clear_follow_up();

revoke execute on function public.crm_activities_lead_guard() from public, anon, authenticated;
revoke execute on function public.crm_activities_next_follow_up() from public, anon, authenticated;
revoke execute on function public.crm_leads_clear_follow_up() from public, anon, authenticated;

-- Replaces text in a function, and stops if a text is not there exactly once.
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

-- The automatic date is not a change someone made: keep it out of History.
select pg_temp.patch('crm_audit()', array[
  ['o := to_jsonb(old) - ''updated_at'' - ''custom_fields'';', 'o := to_jsonb(old) - ''updated_at'' - ''custom_fields'' - ''next_follow_up_at'';'],
  ['n := to_jsonb(new) - ''updated_at'' - ''custom_fields'';', 'n := to_jsonb(new) - ''updated_at'' - ''custom_fields'' - ''next_follow_up_at'';']]);

-- Built-in field: new companies
select pg_temp.patch('crm_seed_account(uuid)', array[[
  $a$    ('leads','notes',           'Description',      'textarea', false, false, 'Description Information', 1, 1, '[]'),$a$,
  $a$    ('leads','notes',           'Description',      'textarea', false, false, 'Description Information', 1, 1, '[]'),
    ('leads','next_follow_up_at', 'Next Follow-up', 'datetime', false, false, 'Lead Information', 2, 99, '[]'),$a$]]);

-- Built-in field: existing companies (after their last Lead Information field)
select set_config('crm.seeding', 'on', true);
insert into public.crm_fields (account_id, module_id, api_name, label, field_type, is_system, section, col, position)
select m.account_id, m.id, 'next_follow_up_at', 'Next Follow-up', 'datetime', true, 'Lead Information', 2,
       coalesce((select max(f.position) from public.crm_fields f where f.module_id = m.id and f.section = 'Lead Information'), 0) + 1
  from public.crm_modules m
 where m.api_name = 'leads'
on conflict (module_id, api_name) do nothing;
select set_config('crm.seeding', 'off', true);

notify pgrst, 'reload schema';
