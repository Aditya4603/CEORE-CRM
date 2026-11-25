-- ============================================================
-- CEORE — "one signup works on CRM + Tasks" fix
--
-- A new signup can only use the CRM and the Task Manager if it has a
-- row in public.crm_users (that row maps the login to an account_id,
-- which both apps use for row-level security).
--
-- This file does TWO things, and is 100% safe to re-run:
--   1. Installs the trigger that auto-creates that row for EVERY future signup.
--   2. Backfills the row for any user who already signed up without one
--      (e.g. people who registered before the trigger existed).
--
-- Each new signup becomes the admin of their own fresh workspace (account).
--
-- HOW TO RUN: Supabase -> SQL Editor -> paste this whole file -> Run.
-- ============================================================

-- 1) The function + trigger: fire on every new auth user, create their crm_users row.
create or replace function public.handle_new_crm_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.crm_users (id, account_id, name, email, role)
  values (
    new.id,
    gen_random_uuid(),                              -- fresh workspace per signup
    coalesce(new.raw_user_meta_data->>'name', new.email),
    new.email,
    'admin'
  )
  on conflict (id) do nothing;                      -- never clobber an existing row
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_crm_user();

-- 2) Backfill: give a crm_users row to anyone who signed up WITHOUT one.
insert into public.crm_users (id, account_id, name, email, role)
select
  u.id,
  gen_random_uuid(),
  coalesce(u.raw_user_meta_data->>'name', u.email),
  u.email,
  'admin'
from auth.users u
left join public.crm_users c on c.id = u.id
where c.id is null;

-- ---- Checks (optional — run these to confirm) --------------------------------
-- Trigger is installed (should return 1 row):
--   select tgname from pg_trigger where tgname = 'on_auth_user_created';
--
-- Everyone now has a crm_users row (should return 0):
--   select count(*) from auth.users u
--   left join public.crm_users c on c.id = u.id
--   where c.id is null;
