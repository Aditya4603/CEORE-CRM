-- ============================================================
-- C-ORE CRM — self-serve onboarding
-- Auto-provision a CRM tenant (crm_users row) for every new signup,
-- so adding a customer no longer needs manual SQL.
--
-- Each new auth user becomes the ADMIN of a brand-new account (tenant).
-- Inviting teammates into an existing account is a later phase.
--
-- HOW TO RUN: Supabase -> SQL Editor -> paste -> Run. Safe to re-run.
-- ============================================================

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
    gen_random_uuid(),                              -- fresh tenant per signup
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

-- Verify (should list the trigger):
-- select tgname from pg_trigger where tgname = 'on_auth_user_created';
