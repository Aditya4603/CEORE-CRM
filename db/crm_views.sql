-- Saved list views (Zoho "custom views"): filters + sort + columns + layout.
-- Private to the creator unless shared with the whole company.
-- Applied live as migration "crm_views".

create table if not exists public.crm_views (
  id          uuid primary key default gen_random_uuid(),
  account_id  uuid not null,
  owner_id    uuid not null references public.crm_users(id) on delete cascade,
  module_api  text not null,                          -- 'leads', 'deals', ...
  name        text not null check (length(trim(name)) between 1 and 80),
  filters     jsonb not null default '[]'::jsonb,     -- [{field, op, value}]
  sorters     jsonb not null default '[]'::jsonb,     -- [{field, order}]
  columns     jsonb not null default '[]'::jsonb,     -- extra column api_names
  layout      text not null default 'list' check (layout in ('list', 'kanban')),
  shared      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists crm_views_lookup on public.crm_views (account_id, module_api);

drop trigger if exists trg_crm_views_touch on public.crm_views;
create trigger trg_crm_views_touch before update on public.crm_views
  for each row execute function crm_touch_updated_at();

alter table public.crm_views enable row level security;

drop policy if exists crm_views_read on public.crm_views;
create policy crm_views_read on public.crm_views for select to authenticated
  using (account_id = crm_current_account_id() and (shared or owner_id = auth.uid()));

drop policy if exists crm_views_write on public.crm_views;
create policy crm_views_write on public.crm_views for all to authenticated
  using (account_id = crm_current_account_id() and owner_id = auth.uid())
  with check (account_id = crm_current_account_id() and owner_id = auth.uid());
