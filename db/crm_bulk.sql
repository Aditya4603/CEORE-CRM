-- Bulk tools for big lists (e.g. 39k imported leads) and a duplicate check.
-- All functions run as the caller (security invoker), so row-level security
-- and the roles in crm_roles.sql apply: nobody can bulk-change or see records
-- they could not change or see one by one. Changes are written to the audit log
-- by the normal triggers.

-- Change one field on many records. Only whitelisted, safe fields.
create or replace function public.crm_bulk_update(p_table text, p_ids uuid[], p_column text, p_value text)
returns integer language plpgsql set search_path = public as $$
declare
  v_acct uuid := crm_current_account_id();
  n int;
begin
  if v_acct is null then raise exception 'No CRM company for this user'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 then return 0; end if;
  if array_length(p_ids, 1) > 1000 then raise exception 'At most 1000 records per call'; end if;
  if not (
       (p_table in ('crm_leads', 'crm_contacts', 'crm_organizations', 'crm_deals') and p_column = 'owner_id')
    or (p_table = 'crm_leads' and p_column in ('status', 'source', 'rating'))
  ) then
    raise exception 'This field cannot be changed in bulk';
  end if;
  if p_column = 'owner_id' then
    if p_value is null then raise exception 'Choose an owner'; end if;
    if not exists (select 1 from crm_users where id = p_value::uuid and account_id = v_acct)
       and not exists (select 1 from company_members where company_account_id = v_acct and member_id = p_value::uuid) then
      raise exception 'The new owner is not in your company';
    end if;
    execute format('update %I set owner_id = $1 where id = any($2) and account_id = $3', p_table)
      using p_value::uuid, p_ids, v_acct;
  else
    execute format('update %I set %I = $1 where id = any($2) and account_id = $3', p_table, p_column)
      using nullif(p_value, ''), p_ids, v_acct;
  end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- Delete many records: admins only (they can still be restored one by one
-- from the audit log).
create or replace function public.crm_bulk_delete(p_table text, p_ids uuid[])
returns integer language plpgsql set search_path = public as $$
declare
  v_acct uuid := crm_current_account_id();
  n int;
begin
  if not crm_is_admin() then raise exception 'Only admins can delete in bulk'; end if;
  if p_table not in ('crm_leads', 'crm_contacts', 'crm_organizations', 'crm_deals') then
    raise exception 'Not allowed';
  end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 then return 0; end if;
  if array_length(p_ids, 1) > 1000 then raise exception 'At most 1000 records per call'; end if;
  execute format('delete from %I where id = any($1) and account_id = $2', p_table) using p_ids, v_acct;
  get diagnostics n = row_count;
  return n;
end $$;

-- Possible duplicates of a new record: same email, same phone (last 10 digits,
-- any formatting) or, for companies, same name. Only records the caller can see.
create or replace function public.crm_find_duplicates(p_table text, p_email text, p_phone text, p_name text)
returns table (id uuid, label text, matched text)
language plpgsql stable set search_path = public as $$
declare
  e text := lower(nullif(btrim(coalesce(p_email, '')), ''));
  ph text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
  nm text := lower(nullif(btrim(coalesce(p_name, '')), ''));
begin
  if length(ph) < 7 then ph := null; end if;
  if p_table = 'crm_leads' then
    return query
      select l.id, btrim(concat_ws(' ', l.first_name, l.last_name)),
             case when e is not null and lower(l.email) = e then 'email' else 'phone' end
        from crm_leads l
       where (e is not null and lower(l.email) = e)
          or (ph is not null and (right(regexp_replace(coalesce(l.phone, ''), '\D', '', 'g'), 10) = ph
                               or right(regexp_replace(coalesce(l.mobile, ''), '\D', '', 'g'), 10) = ph))
       limit 5;
  elsif p_table = 'crm_contacts' then
    return query
      select c.id, btrim(concat_ws(' ', c.first_name, c.last_name)),
             case when e is not null and lower(c.email) = e then 'email' else 'phone' end
        from crm_contacts c
       where (e is not null and lower(c.email) = e)
          or (ph is not null and (right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 10) = ph
                               or right(regexp_replace(coalesce(c.mobile, ''), '\D', '', 'g'), 10) = ph))
       limit 5;
  elsif p_table = 'crm_organizations' then
    return query
      select o.id, o.name,
             case when nm is not null and lower(btrim(o.name)) = nm then 'name'
                  when e is not null and lower(o.email) = e then 'email' else 'phone' end
        from crm_organizations o
       where (nm is not null and lower(btrim(o.name)) = nm)
          or (e is not null and lower(o.email) = e)
          or (ph is not null and right(regexp_replace(coalesce(o.phone, ''), '\D', '', 'g'), 10) = ph)
       limit 5;
  end if;
end $$;

revoke execute on function public.crm_bulk_update(text, uuid[], text, text) from public, anon;
revoke execute on function public.crm_bulk_delete(text, uuid[]) from public, anon;
revoke execute on function public.crm_find_duplicates(text, text, text, text) from public, anon;
grant execute on function public.crm_bulk_update(text, uuid[], text, text) to authenticated;
grant execute on function public.crm_bulk_delete(text, uuid[]) to authenticated;
grant execute on function public.crm_find_duplicates(text, text, text, text) to authenticated;
