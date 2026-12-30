-- Comments on leads, contacts, companies and deals.
-- Whoever can open the record can read and add comments. Only the writer can edit one;
-- the writer or an admin can delete it. The database fills in company and writer.
-- No foreign key to the record: a deleted record's comments are hidden, and come back
-- when an admin restores it.

create table if not exists public.crm_comments (
  id         uuid primary key default gen_random_uuid(),
  account_id uuid not null default public.crm_current_account_id(),
  table_name text not null check (table_name in ('crm_leads', 'crm_contacts', 'crm_organizations', 'crm_deals')),
  record_id  uuid not null,
  body       text not null check (btrim(body) <> '' and length(body) <= 5000),
  author_id  uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  edited_at  timestamptz
);
create index if not exists crm_comments_record on public.crm_comments (record_id, created_at desc);

create or replace function public.crm_comment_edited() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.body is distinct from old.body then new.edited_at := now(); end if;
  return new;
end $$;
revoke execute on function public.crm_comment_edited() from public, anon, authenticated;
drop trigger if exists trg_crm_comments_edited on public.crm_comments;
create trigger trg_crm_comments_edited before update on public.crm_comments
  for each row execute function public.crm_comment_edited();

alter table public.crm_comments enable row level security;
revoke all on public.crm_comments from anon, authenticated;
grant select, delete on public.crm_comments to authenticated;
grant insert (table_name, record_id, body), update (body) on public.crm_comments to authenticated;

-- crm_audit_visible = "can the caller open this record?" (follows the record's own rules)
drop policy if exists crm_comments_read on public.crm_comments;
create policy crm_comments_read on public.crm_comments for select to authenticated
  using (account_id = (select crm_current_account_id()) and crm_audit_visible(table_name, record_id));
drop policy if exists crm_comments_add on public.crm_comments;
create policy crm_comments_add on public.crm_comments for insert to authenticated
  with check (account_id = (select crm_current_account_id()) and author_id = (select auth.uid())
              and crm_audit_visible(table_name, record_id));
drop policy if exists crm_comments_edit on public.crm_comments;
create policy crm_comments_edit on public.crm_comments for update to authenticated
  using (account_id = (select crm_current_account_id()) and author_id = (select auth.uid()))
  with check (account_id = (select crm_current_account_id()) and author_id = (select auth.uid()));
drop policy if exists crm_comments_delete on public.crm_comments;
create policy crm_comments_delete on public.crm_comments for delete to authenticated
  using (account_id = (select crm_current_account_id()) and (author_id = (select auth.uid()) or (select crm_is_admin())));

-- A converted lead's comments also show on the deal, contact and company made from it.
create index if not exists crm_leads_converted_deal    on public.crm_leads (converted_deal_id)         where converted_deal_id is not null;
create index if not exists crm_leads_converted_contact on public.crm_leads (converted_contact_id)      where converted_contact_id is not null;
create index if not exists crm_leads_converted_company on public.crm_leads (converted_organization_id) where converted_organization_id is not null;
