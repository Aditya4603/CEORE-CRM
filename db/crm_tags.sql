-- Tags on leads, contacts, companies and deals: a list of words on the record.
-- They follow the record's own access rules and show in its history.
-- Run after crm_lead_utm.sql, and run crm_import_records.sql after this file.

alter table public.crm_leads         add column if not exists tags text[] not null default '{}';
alter table public.crm_contacts      add column if not exists tags text[] not null default '{}';
alter table public.crm_organizations add column if not exists tags text[] not null default '{}';
alter table public.crm_deals         add column if not exists tags text[] not null default '{}';

-- Tidy tags on every write: no blanks, no repeats ("Hot" = "hot"), at most 50 letters and 50 tags.
-- Also turns null into "no tags", so records deleted before tags existed can still be restored.
create or replace function public.crm_clean_tags() returns trigger
language plpgsql set search_path = public as $$
begin
  new.tags := coalesce((
    select (array_agg(t order by n))[1:50] from (
      select distinct on (lower(t)) t, n from (
        select btrim(left(btrim(regexp_replace(x, '[\s,;"\\{}]+', ' ', 'g')), 50)) as t, n
          from unnest(new.tags) with ordinality u(x, n)) a
       where t <> '' order by lower(t), n) b), '{}');
  return new;
end $$;
revoke execute on function public.crm_clean_tags() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['crm_leads', 'crm_contacts', 'crm_organizations', 'crm_deals'] loop
    execute format('drop trigger if exists trg_%s_tags on public.%I', t, t);
    execute format('create trigger trg_%s_tags before insert or update of tags on public.%I
                    for each row execute function public.crm_clean_tags()', t, t);
  end loop;
end $$;

-- Tags already used on records the caller can see, most used first.
create or replace function public.crm_tag_options()
returns table (tag text, uses bigint)
language sql stable security invoker set search_path = public as $$
  select t, count(*) from (
    select unnest(tags) as t from crm_leads where tags <> '{}'
    union all select unnest(tags) from crm_contacts where tags <> '{}'
    union all select unnest(tags) from crm_organizations where tags <> '{}'
    union all select unnest(tags) from crm_deals where tags <> '{}') x
  group by t order by count(*) desc, t limit 500;
$$;
revoke execute on function public.crm_tag_options() from public, anon;
grant execute on function public.crm_tag_options() to authenticated;

-- Lead import: keep the file's tags and add them to the ones already there.
create function pg_temp.patch(fn regprocedure, pairs text[]) returns void language plpgsql as $p$
declare d text := pg_get_functiondef(fn); i int;
begin
  if position('excluded.tags' in d) > 0 then return; end if;   -- already patched
  for i in 1 .. array_length(pairs, 1) loop
    if (length(d) - length(replace(d, pairs[i][1], ''))) / length(pairs[i][1]) <> 1 then
      raise exception '%: expected exactly one match for: %', fn, pairs[i][1];
    end if;
    d := replace(d, pairs[i][1], pairs[i][2]);
  end loop;
  execute d;
end $p$;
select pg_temp.patch('public.crm_import_leads(jsonb)', array[
  ['custom_fields, created_at,', 'custom_fields, created_at, tags,'],
  ['coalesce(created_at, now()),', 'coalesce(created_at, now()), tags,'],
  ['= t.custom_fields || excluded.custom_fields,', '= t.custom_fields || excluded.custom_fields,
      tags            = t.tags || excluded.tags,']]);
