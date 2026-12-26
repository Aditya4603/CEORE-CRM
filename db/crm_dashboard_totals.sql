-- Dashboard totals over every deal and activity the user can see (the page used to
-- add up at most 500 rows). Security invoker: RLS decides which rows count.
-- The day and month limits come from the browser, so they follow the user's time zone.
-- Deal values are kept apart per currency: there are no exchange rates in the CRM.

create or replace function public.crm_dashboard_totals(p_month_start timestamptz, p_day_start timestamptz, p_day_end timestamptz)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'stages', (select coalesce(jsonb_agg(s), '[]') from (
        select pipeline_id, stage, currency, count(*) as count, coalesce(sum(value), 0) as value
          from crm_deals where status = 'open' group by pipeline_id, stage, currency) s),
    'won', (select coalesce(jsonb_agg(w), '[]') from (
        select currency, coalesce(sum(value), 0) as value from crm_deals
         where status = 'won' and coalesce(closed_at, updated_at) >= p_month_start group by currency) w),
    'tasks', (select jsonb_build_object(
          'open', count(*),
          'due_today', count(*) filter (where due_date >= p_day_start and due_date < p_day_end),
          'overdue', count(*) filter (where due_date < p_day_start))
        from crm_activities where done is not true));
$$;

revoke execute on function public.crm_dashboard_totals(timestamptz, timestamptz, timestamptz) from public, anon;
grant execute on function public.crm_dashboard_totals(timestamptz, timestamptz, timestamptz) to authenticated;
