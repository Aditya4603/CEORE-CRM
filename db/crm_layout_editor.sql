-- Settings → Modules & Fields: save a module's whole layout in one transaction.
-- security invoker: the caller's RLS applies (only company admins can write
-- crm_modules / crm_fields), and the crm_fields guard trigger still blocks
-- deleting built-in fields or weakening mandatory ones.
create or replace function public.crm_save_layout(
  p_module_id uuid,
  p_sections  jsonb,           -- ["Lead Information", ...] in display order
  p_fields    jsonb,           -- [{id?, label, field_type, required, options, section, col, position, is_unused}]
  p_deleted   uuid[] default '{}'
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  r record;
  base text;
  api text;
  n int;
  ins int := 0;
  upd int := 0;
  del int := 0;
begin
  if jsonb_typeof(p_sections) <> 'array' or jsonb_array_length(p_sections) = 0 then
    raise exception 'A layout needs at least one section';
  end if;

  update crm_modules set sections = p_sections where id = p_module_id;
  if not found then
    raise exception 'Module not found, or you are not an admin of this company';
  end if;

  delete from crm_fields where id = any(p_deleted) and module_id = p_module_id;
  get diagnostics del = row_count;

  for r in
    select * from jsonb_to_recordset(p_fields) as x(
      id uuid, label text, field_type text, required boolean, options jsonb,
      section text, col int, "position" int, is_unused boolean)
  loop
    if coalesce(btrim(r.label), '') = '' then
      raise exception 'Every field needs a name';
    end if;
    if r.id is not null then
      update crm_fields set
        label = btrim(r.label),
        required = coalesce(r.required, false),
        options = coalesce(r.options, options),
        section = r.section,
        col = coalesce(r.col, 1),
        "position" = coalesce(r."position", 0),
        is_unused = coalesce(r.is_unused, false)
      where id = r.id and module_id = p_module_id;
      upd := upd + 1;
    else
      base := 'cf_' || coalesce(nullif(btrim(left(regexp_replace(lower(r.label), '[^a-z0-9]+', '_', 'g'), 40), '_'), ''), 'field');
      api := base;
      n := 1;
      while exists (select 1 from crm_fields where module_id = p_module_id and api_name = api) loop
        n := n + 1;
        api := base || '_' || n;
      end loop;
      insert into crm_fields (account_id, module_id, api_name, label, field_type, is_system, is_locked,
                              required, options, section, col, "position", is_unused)
      select m.account_id, m.id, api, btrim(r.label), r.field_type, false, false,
             coalesce(r.required, false), coalesce(r.options, '[]'::jsonb), r.section,
             coalesce(r.col, 1), coalesce(r."position", 0), coalesce(r.is_unused, false)
      from crm_modules m where m.id = p_module_id;
      ins := ins + 1;
    end if;
  end loop;

  return jsonb_build_object('inserted', ins, 'updated', upd, 'deleted', del);
end;
$$;

revoke all on function public.crm_save_layout(uuid, jsonb, jsonb, uuid[]) from public, anon;
grant execute on function public.crm_save_layout(uuid, jsonb, jsonb, uuid[]) to authenticated;
