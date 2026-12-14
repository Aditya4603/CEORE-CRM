-- Campaign tracking on leads: utm_source, utm_medium, utm_campaign, utm_term,
-- utm_content. Real columns + built-in fields, so they show on the lead, in list
-- columns, filters, export and import. Filled by web forms and the webhook.
-- Patches functions from crm_builder_step1, crm_import_leads, crm_lead_webhook and
-- crm_web_forms, so run it after those (and again if one of them is re-run).
-- Applied live as migration "crm_lead_utm".

alter table public.crm_leads
  add column if not exists utm_source   text,
  add column if not exists utm_medium   text,
  add column if not exists utm_campaign text,
  add column if not exists utm_term     text,
  add column if not exists utm_content  text;

-- Replaces text in a function, and stops if a text is not there exactly once.
create function pg_temp.patch(fn regprocedure, pairs text[]) returns void language plpgsql as $p$
declare d text := pg_get_functiondef(fn); i int;
begin
  for i in 1 .. array_length(pairs, 1) loop
    if (length(d) - length(replace(d, pairs[i][1], ''))) / length(pairs[i][1]) <> 1 then
      raise exception '%: expected exactly one match for: %', fn, pairs[i][1];
    end if;
    d := replace(d, pairs[i][1], pairs[i][2]);
  end loop;
  execute d;
end $p$;

-- New companies
select pg_temp.patch('crm_seed_account(uuid)', array[[
  $a$    ('leads','notes',           'Description',      'textarea', false, false, 'Description Information', 1, 1, '[]'),$a$,
  $a$    ('leads','notes',           'Description',      'textarea', false, false, 'Description Information', 1, 1, '[]'),
    ('leads','utm_source',      'UTM Source',       'text',     false, false, 'Campaign Tracking', 1, 1, '[]'),
    ('leads','utm_medium',      'UTM Medium',       'text',     false, false, 'Campaign Tracking', 2, 1, '[]'),
    ('leads','utm_campaign',    'UTM Campaign',     'text',     false, false, 'Campaign Tracking', 1, 2, '[]'),
    ('leads','utm_term',        'UTM Term',         'text',     false, false, 'Campaign Tracking', 2, 2, '[]'),
    ('leads','utm_content',     'UTM Content',      'text',     false, false, 'Campaign Tracking', 1, 3, '[]'),$a$]]);

-- Existing companies
select set_config('crm.seeding', 'on', true);
insert into public.crm_fields (account_id, module_id, api_name, label, field_type, is_system, section, col, position)
select m.account_id, m.id, v.api_name, v.label, 'text', true, 'Campaign Tracking', v.col, v.pos
  from public.crm_modules m
 cross join (values ('utm_source','UTM Source',1,1), ('utm_medium','UTM Medium',2,1), ('utm_campaign','UTM Campaign',1,2),
                    ('utm_term','UTM Term',2,2), ('utm_content','UTM Content',1,3)) v(api_name, label, col, pos)
 where m.api_name = 'leads'
on conflict (module_id, api_name) do nothing;
select set_config('crm.seeding', 'off', true);

-- Zoho / Excel import
select pg_temp.patch('crm_import_leads(jsonb)', array[
  ['country, notes, custom_fields, created_at)', 'country, notes, custom_fields, created_at,
      utm_source, utm_medium, utm_campaign, utm_term, utm_content)'],
  ['coalesce(created_at, now())', 'coalesce(created_at, now()),
      utm_source, utm_medium, utm_campaign, utm_term, utm_content'],
  ['= t.custom_fields || excluded.custom_fields', '= t.custom_fields || excluded.custom_fields,
      utm_source      = coalesce(excluded.utm_source, t.utm_source),
      utm_medium      = coalesce(excluded.utm_medium, t.utm_medium),
      utm_campaign    = coalesce(excluded.utm_campaign, t.utm_campaign),
      utm_term        = coalesce(excluded.utm_term, t.utm_term),
      utm_content     = coalesce(excluded.utm_content, t.utm_content)']]);

-- Webhook
select pg_temp.patch('crm_webhook_create_lead(text, jsonb)', array[
  ['''external_id''];', '''external_id'',
                       ''utm_source'',''utm_medium'',''utm_campaign'',''utm_term'',''utm_content''];'],
  ['country, notes, custom_fields)', 'country, notes, custom_fields, utm_source, utm_medium, utm_campaign, utm_term, utm_content)'],
  ['r.country, r.notes, cf', 'r.country, r.notes, cf,
    r.utm_source, r.utm_medium, r.utm_campaign, r.utm_term, r.utm_content']]);

-- Web forms: one more parameter, so the old version is dropped.
select pg_temp.patch('crm_web_form_submit(uuid, jsonb, text)', array[
  ['p_trap text DEFAULT ''''::text)', 'p_trap text DEFAULT ''''::text, p_utm jsonb DEFAULT ''{}''::jsonb)'],
  ['country, notes, custom_fields)', 'country, notes, custom_fields,
    utm_source, utm_medium, utm_campaign, utm_term, utm_content)'],
  ['r.country, r.notes, cf', 'r.country, r.notes, cf,
    left(nullif(trim(p_utm->>''utm_source''), ''''), 300), left(nullif(trim(p_utm->>''utm_medium''), ''''), 300),
    left(nullif(trim(p_utm->>''utm_campaign''), ''''), 300), left(nullif(trim(p_utm->>''utm_term''), ''''), 300),
    left(nullif(trim(p_utm->>''utm_content''), ''''), 300)']]);
drop function public.crm_web_form_submit(uuid, jsonb, text);
revoke execute on function public.crm_web_form_submit(uuid, jsonb, text, jsonb) from public;
grant execute on function public.crm_web_form_submit(uuid, jsonb, text, jsonb) to anon, authenticated;
notify pgrst, 'reload schema';
