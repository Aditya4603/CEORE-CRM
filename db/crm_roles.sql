-- Safety: user roles (Admin / Manager / Sales rep) enforced by the database.
--
--   admin   – everything: Settings, Audit log, restore, users & roles.
--   manager – sees and edits every record in the company; no Settings.
--   rep     – sees and edits only records they own (owner_id = themselves),
--             and can only create records owned by themselves.
--
-- Also closes loopholes found while building this:
--   * users could UPDATE their own crm_users row, including role and account_id
--     (= move themselves into another company) and email (= claim someone
--     else's invite). Now only "name" is editable by the user.
--   * any member could create invites (any role) or insert them directly.
--     Now only admins can, and the role must be admin / manager / rep.

-- 1. Roles ----------------------------------------------------------------------
alter table public.crm_users drop constraint if exists crm_users_role_check;
alter table public.crm_users add constraint crm_users_role_check check (role in ('admin', 'manager', 'rep'));

revoke update on public.crm_users from anon, authenticated;
grant update (name) on public.crm_users to authenticated;

create or replace function public.crm_current_role() returns text
language sql stable security definer set search_path = public as $$
  select role from crm_users where id = auth.uid();
$$;
create or replace function public.crm_sees_all() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('admin', 'manager') from crm_users where id = auth.uid()), false);
$$;
revoke execute on function public.crm_current_role() from public, anon;
revoke execute on function public.crm_sees_all() from public, anon;
grant execute on function public.crm_current_role() to authenticated;
grant execute on function public.crm_sees_all() to authenticated;

-- 2. Records: reps only see / change their own ------------------------------------
do $$
declare
  t text;
  p record;
begin
  foreach t in array array['crm_leads', 'crm_contacts', 'crm_organizations', 'crm_deals', 'crm_activities'] loop
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format($f$
      create policy crm_records_access on public.%I for all
        using (account_id = (select crm_current_account_id())
               and ((select crm_sees_all()) or owner_id = (select auth.uid())))
        with check (account_id = (select crm_current_account_id())
               and ((select crm_sees_all()) or owner_id = (select auth.uid())))
    $f$, t);
  end loop;
end $$;

-- 3. History: reps see the history of records they can see -----------------------
create or replace function public.crm_audit_visible(t text, rid uuid) returns boolean
language sql stable set search_path = public as $$
  select case t
    when 'crm_leads'         then exists (select 1 from crm_leads where id = rid)
    when 'crm_contacts'      then exists (select 1 from crm_contacts where id = rid)
    when 'crm_organizations' then exists (select 1 from crm_organizations where id = rid)
    when 'crm_deals'         then exists (select 1 from crm_deals where id = rid)
    when 'crm_activities'    then exists (select 1 from crm_activities where id = rid)
    else false end;
$$;
drop policy if exists crm_audit_log_read on public.crm_audit_log;
create policy crm_audit_log_read on public.crm_audit_log for select
  using (account_id = (select crm_current_account_id())
         and ((select crm_sees_all())
              or changed_by = (select auth.uid())
              or crm_audit_visible(table_name, record_id)));

-- 4. Invites: admins only, valid roles only --------------------------------------
drop policy if exists crm_invites_owner on public.crm_invites;
create policy crm_invites_admin on public.crm_invites for all
  using (account_id = crm_current_account_id() and crm_is_admin())
  with check (account_id = crm_current_account_id() and crm_is_admin()
              and role in ('admin', 'manager', 'rep'));

create or replace function public.create_crm_invite(p_email text, p_role text default 'rep')
returns crm_invites language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_account uuid;
  v_row crm_invites;
  v_role text := case when coalesce(p_role, '') in ('', 'member') then 'rep' else p_role end;
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  if not crm_is_admin() then raise exception 'Only admins can invite users'; end if;
  if v_role not in ('admin', 'manager', 'rep') then raise exception 'Role must be admin, manager or rep'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid email address'; end if;
  select account_id into v_account from crm_users where id = v_uid;
  if exists (select 1 from crm_users where account_id = v_account and lower(email) = v_email) then
    raise exception 'This person is already in your company';
  end if;
  select * into v_row from crm_invites
   where account_id = v_account and lower(email) = v_email and status = 'pending' limit 1;
  if v_row.id is not null then
    update crm_invites set role = v_role where id = v_row.id returning * into v_row;
    return v_row;
  end if;
  insert into crm_invites (account_id, email, role, invited_by)
  values (v_account, v_email, v_role, v_uid)
  returning * into v_row;
  return v_row;
end $$;

create or replace function public.accept_crm_invite(p_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_inv crm_invites;
  v_old uuid;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select email, account_id into v_email, v_old from crm_users where id = v_uid;
  select * into v_inv from crm_invites
   where token = p_token and status = 'pending' and lower(email) = lower(v_email) limit 1;
  if v_inv.id is null then raise exception 'invite not found or not for you'; end if;
  if v_inv.role not in ('admin', 'manager', 'rep') then raise exception 'This invite has an invalid role'; end if;
  -- Joining moves you out of your current workspace. Never strand a team or data there.
  if exists (select 1 from crm_users where account_id = v_old and id <> v_uid) then
    raise exception 'Other people use your current CRM company. Make someone else admin there and leave it first.';
  end if;
  if exists (select 1 from crm_leads where account_id = v_old)
     or exists (select 1 from crm_contacts where account_id = v_old)
     or exists (select 1 from crm_organizations where account_id = v_old)
     or exists (select 1 from crm_deals where account_id = v_old) then
    raise exception 'Your current CRM company has records. Joining would leave them behind, so this needs an admin to move you.';
  end if;
  update crm_users set account_id = v_inv.account_id, role = v_inv.role where id = v_uid;
  update crm_invites set status = 'accepted', accepted_at = now() where id = v_inv.id;
  insert into crm_audit_log (account_id, table_name, record_id, record_label, action, changes, changed_by)
  values (v_inv.account_id, 'crm_users', v_uid, v_email, 'update',
          jsonb_build_object('role', jsonb_build_object('old', null, 'new', v_inv.role),
                             'joined', jsonb_build_object('old', null, 'new', true)), v_uid);
  return v_inv.account_id;
end $$;

-- 5. Changing someone's role (admins only; never leaves a company without an admin)
create or replace function public.crm_set_user_role(p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_acct uuid := crm_current_account_id();
  u crm_users;
begin
  if not crm_is_admin() then raise exception 'Only admins can change roles'; end if;
  if p_role not in ('admin', 'manager', 'rep') then raise exception 'Role must be admin, manager or rep'; end if;
  select * into u from crm_users where id = p_user and account_id = v_acct;
  if not found then raise exception 'User not found in your company'; end if;
  if u.role = p_role then return; end if;
  if u.role = 'admin' and not exists (select 1 from crm_users where account_id = v_acct and role = 'admin' and id <> p_user) then
    raise exception 'Your company needs at least one admin. Make someone else admin first.';
  end if;
  update crm_users set role = p_role where id = p_user;
  insert into crm_audit_log (account_id, table_name, record_id, record_label, action, changes, changed_by)
  values (v_acct, 'crm_users', p_user, coalesce(u.name, u.email), 'update',
          jsonb_build_object('role', jsonb_build_object('old', u.role, 'new', p_role)), auth.uid());
end $$;
revoke execute on function public.crm_set_user_role(uuid, text) from public, anon;
grant execute on function public.crm_set_user_role(uuid, text) to authenticated;

-- Removing someone: they lose access at once and get a fresh empty workspace of
-- their own. Records they owned stay in the company (reassign them later).
create or replace function public.crm_remove_user(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_acct uuid := crm_current_account_id();
  v_new uuid := gen_random_uuid();
  u crm_users;
begin
  if not crm_is_admin() then raise exception 'Only admins can remove users'; end if;
  if p_user = auth.uid() then raise exception 'You cannot remove yourself'; end if;
  select * into u from crm_users where id = p_user and account_id = v_acct;
  if not found then raise exception 'User not found in your company'; end if;
  update crm_users set account_id = v_new, role = 'admin' where id = p_user;
  perform crm_seed_account(v_new);
  update crm_invites set status = 'revoked' where account_id = v_acct and lower(email) = lower(u.email) and status = 'pending';
  insert into crm_audit_log (account_id, table_name, record_id, record_label, action, changes, changed_by)
  values (v_acct, 'crm_users', p_user, coalesce(u.name, u.email), 'delete',
          jsonb_build_object('role', jsonb_build_object('old', u.role, 'new', null)), auth.uid());
end $$;
revoke execute on function public.crm_remove_user(uuid) from public, anon;
grant execute on function public.crm_remove_user(uuid) to authenticated;

update public.crm_invites set role = 'rep' where role = 'member';
alter table public.crm_invites drop constraint if exists crm_invites_role_check;
alter table public.crm_invites add constraint crm_invites_role_check check (role in ('admin', 'manager', 'rep'));
alter table public.crm_invites alter column role set default 'rep';

-- 6. Owner pickers also list CRM users who joined by invite -----------------------
create or replace function public.list_company_members()
returns table (member_id uuid, member_email text, member_name text)
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_account uuid;
begin
  if v_uid is null then raise exception 'not authenticated'; end if;
  select account_id into v_account from crm_users where id = v_uid;
  if v_account is null then return; end if;
  return query
    select x.member_id, x.member_email, x.member_name from (
      select m.member_id,
             coalesce(u.email, m.member_email) as member_email,
             coalesce(u.name,  m.member_name)  as member_name
        from company_members m
        left join crm_users u on u.id = m.member_id
       where m.company_account_id = v_account
      union
      select u.id, u.email, u.name from crm_users u where u.account_id = v_account and u.id <> v_uid
    ) x
    order by 3 nulls last, 2;
end $$;
