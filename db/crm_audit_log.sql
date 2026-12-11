-- Safety: change history (audit log) for the CRM.
--
-- * Every insert / update / delete on CRM records and on fields & pipelines is
--   written by a database trigger, so it cannot be skipped by any screen,
--   import, webhook or direct API call.
-- * Updates store only the fields that changed: {"field": {"old": .., "new": ..}}.
-- * Deletes store the whole row, so an admin can restore the record.
-- * The log is read-only for everyone: no insert/update/delete rights.
-- * changed_by is null for system writes (webhook, cascades run by the database).

create table if not exists public.crm_audit_log (
  id           bigserial primary key,
  account_id   uuid not null,
  table_name   text not null,
  record_id    uuid not null,
  record_label text,
  action       text not null check (action in ('insert', 'update', 'delete', 'restore')),
  changes      jsonb,
  old_row      jsonb,
  changed_by   uuid,
  changed_at   timestamptz not null default now()
);
create index if not exists crm_audit_log_record on public.crm_audit_log (table_name, record_id, changed_at desc);
create index if not exists crm_audit_log_account on public.crm_audit_log (account_id, changed_at desc);

alter table public.crm_audit_log enable row level security;
revoke all on public.crm_audit_log from anon, authenticated;
grant select on public.crm_audit_log to authenticated;
revoke all on sequence public.crm_audit_log_id_seq from anon, authenticated;
drop policy if exists crm_audit_log_read on public.crm_audit_log;
create policy crm_audit_log_read on public.crm_audit_log for select
  using (account_id = crm_current_account_id());

create or replace function public.crm_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r   jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  o   jsonb;
  n   jsonb;
  ch  jsonb := '{}'::jsonb;
  k   text;
  act text := lower(tg_op);
  lbl text;
begin
  if tg_op = 'UPDATE' then
    o := to_jsonb(old) - 'updated_at' - 'custom_fields';
    n := to_jsonb(new) - 'updated_at' - 'custom_fields';
    for k in select key from jsonb_each(n) loop
      if (o -> k) is distinct from (n -> k) then
        ch := ch || jsonb_build_object(k, jsonb_build_object('old', o -> k, 'new', n -> k));
      end if;
    end loop;
    o := coalesce(to_jsonb(old) -> 'custom_fields', '{}'::jsonb);
    n := coalesce(to_jsonb(new) -> 'custom_fields', '{}'::jsonb);
    if jsonb_typeof(o) = 'object' and jsonb_typeof(n) = 'object' then
      for k in select key from jsonb_each(o) union select key from jsonb_each(n) loop
        if (o -> k) is distinct from (n -> k) then
          ch := ch || jsonb_build_object('custom_fields.' || k, jsonb_build_object('old', o -> k, 'new', n -> k));
        end if;
      end loop;
    end if;
    if ch = '{}'::jsonb then return null; end if;   -- nothing really changed
  elsif tg_op = 'INSERT' and coalesce(current_setting('crm.audit_action', true), '') = 'restore' then
    act := 'restore';
  end if;

  lbl := coalesce(nullif(btrim(concat_ws(' ', r ->> 'first_name', r ->> 'last_name')), ''),
                  r ->> 'name', r ->> 'subject', r ->> 'label');

  insert into crm_audit_log (account_id, table_name, record_id, record_label, action, changes, old_row, changed_by)
  values ((r ->> 'account_id')::uuid, tg_table_name, (r ->> 'id')::uuid, left(lbl, 200), act,
          case when tg_op = 'UPDATE' then ch end,
          case when tg_op = 'DELETE' then to_jsonb(old) end,
          auth.uid());
  return null;
end $$;
revoke execute on function public.crm_audit() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['crm_leads', 'crm_contacts', 'crm_organizations', 'crm_deals', 'crm_activities',
                           'crm_fields', 'crm_pipelines'] loop
    execute format('drop trigger if exists trg_%s_audit on public.%I', t, t);
    execute format('create trigger trg_%s_audit after insert or update or delete on public.%I
                    for each row execute function public.crm_audit()', t, t);
  end loop;
end $$;

-- Restore a deleted record from the log (admins only). Same id, same values.
create or replace function public.crm_restore_record(p_log_id bigint)
returns uuid language plpgsql set search_path = public as $$
declare
  l record;
begin
  if not crm_is_admin() then raise exception 'Only admins can restore records'; end if;
  select * into l from crm_audit_log where id = p_log_id and account_id = crm_current_account_id();
  if not found then raise exception 'History entry not found'; end if;
  if l.action <> 'delete' or l.old_row is null then raise exception 'Only deleted records can be restored'; end if;
  if l.table_name not in ('crm_leads', 'crm_contacts', 'crm_organizations', 'crm_deals', 'crm_activities') then
    raise exception 'This kind of item cannot be restored here';
  end if;
  if exists (select 1 from crm_audit_log where table_name = l.table_name and record_id = l.record_id
             and action = 'restore' and changed_at > l.changed_at) then
    raise exception 'This record was already restored';
  end if;

  perform set_config('crm.audit_action', 'restore', true);
  begin
    execute format('insert into %I select * from jsonb_populate_record(null::%I, $1)', l.table_name, l.table_name)
      using l.old_row;
  exception
    when unique_violation then
      raise exception 'This record already exists';
    when foreign_key_violation then
      raise exception 'Cannot restore: a linked record (company, contact, deal, layout or pipeline) was deleted. Restore that first.';
  end;
  perform set_config('crm.audit_action', '', true);
  return l.record_id;
end $$;
revoke execute on function public.crm_restore_record(bigint) from public, anon;
grant execute on function public.crm_restore_record(bigint) to authenticated;
