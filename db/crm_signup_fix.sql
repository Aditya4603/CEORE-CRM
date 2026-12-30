-- Sign-ups failed for every app since crm_pipelines_v2 (2026-12-10):
-- "relation crm_pipeline_stages does not exist".
-- These two checks are deferred, so on a sign-up they run at commit as
-- supabase_auth_admin, which has search_path=auth and cannot read CRM tables.
-- Run them as their owner in "public", like the other CRM triggers.
alter function public.crm_check_pipeline_shape() security definer set search_path = public;
alter function public.crm_check_pipeline_defaults() security definer set search_path = public;

revoke all on function public.crm_check_pipeline_shape() from public, anon, authenticated;
revoke all on function public.crm_check_pipeline_defaults() from public, anon, authenticated;
