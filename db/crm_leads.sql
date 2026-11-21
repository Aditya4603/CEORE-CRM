-- ============================================================
-- C-ORE CRM — Leads
-- A lead is a prospect captured BEFORE they are a company/contact/deal
-- (e.g. someone who enquired but has no company record yet).
-- "Convert" later turns a qualified lead into a Company + Contact + Deal.
--
-- Multi-tenant: every row carries account_id and is isolated by RLS,
-- the same pattern as crm_organizations / crm_contacts / crm_deals.
-- The policy mirrors crm_current_account_id() inline so this file is
-- self-contained and safe to run on its own.
--
-- HOW TO RUN: Supabase -> SQL Editor -> paste -> Run. Safe to re-run.
-- ============================================================

create table if not exists public.crm_leads (
  id            uuid primary key default gen_random_uuid(),
  account_id    uuid not null,
  owner_id      uuid,
  first_name    text,
  last_name     text,
  company_name  text,                       -- free text: no company record yet
  title         text,
  email         text,
  phone         text,
  status        text not null default 'new',-- new|contacted|qualified|unqualified|converted
  source        text,
  est_value     numeric default 0,          -- estimated deal size
  currency      text default 'INR',
  notes         text,
  -- conversion bookkeeping (filled when a lead is converted)
  converted_at              timestamptz,
  converted_organization_id uuid,
  converted_contact_id      uuid,
  converted_deal_id         uuid,
  created_at    timestamptz not null default now()
);

create index if not exists crm_leads_account_idx on public.crm_leads (account_id);
create index if not exists crm_leads_status_idx  on public.crm_leads (status);

alter table public.crm_leads enable row level security;

-- Tenant isolation: a user sees/edits only rows in their own account.
drop policy if exists "crm_leads tenant isolation" on public.crm_leads;
create policy "crm_leads tenant isolation"
  on public.crm_leads
  for all
  using      (account_id in (select account_id from public.crm_users where id = auth.uid()))
  with check (account_id in (select account_id from public.crm_users where id = auth.uid()));

-- Verify (should return 0 on a fresh table):
-- select count(*) from public.crm_leads;
