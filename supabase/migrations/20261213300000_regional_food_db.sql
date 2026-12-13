-- Regional food PR 2 (plan: sovafit-ops/plans/nutrition/regional-food-scope.md): the database side of Indian, Brazilian and
-- Turkish foods. Additive only; NO food data here (data comes in later migrations, after the owner approves the sources).
--
--  foods.kind 'ref'       global read-only reference foods (national tables, Sovafit-made dishes). Like usda/off: no workspace,
--                         no owner, every signed-in user reads them; only migrations write them (no grant to anyone).
--                         source_id '<source>:<id>', e.g. taco:123, sov-in:dal-tadka.
--  foods.regions          ISO 3166-1 alpha-2 codes (1 to 5) a ref or custom food belongs to; null = global.
--  food_versions.license  adds 'taco_cite' (TACO, cite the source) and 'sovafit' (Sovafit estimate). ifct/tbca/turkomp only once
--                         permission is granted (a later migration).
--  food_aliases           other names of a food (Hindi, Hinglish, Portuguese, Turkish spellings), max 12 per food, with a
--                         normalised `norm` for search. Read with the food (same visibility); no write grant (migrations only).
--  private.food_norm      SQL twin of foodNorm (packages/shared/src/food/food-norm.ts); one fixture list tests both.
--  search_ref_foods       ranked search over ref foods: text score + region boost only when the caller passes a matching region.
--  food_region_prefs      the client's chosen food region(s). Only the user reads or writes it: not the coach, not other clients.
--  add_meal_items         also accepts ref foods (one line changed; nothing else about logging changes).
--
-- The `unaccent` extension is NOT used: its rules differ from the TypeScript fold (it also maps æ, ø, ł, ligatures …) and it is
-- not immutable, so food_norm uses normalize(NFD) + removal of U+0300–U+036F, exactly like the TypeScript code.
-- Deploy BEFORE the web and phone changes that call search_ref_foods or food_region_prefs (regional food PR 3).

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------------------------------------------
-- food_norm: lower-case, Turkish İ/I/ı -> i first, accents off, ß -> ss, punctuation to spaces, whitespace collapsed,
-- Indian spelling variants mapped word by word. Same steps and order as foodNorm. lower() uses the ICU root collation so
-- the result does not depend on the database locale.
-- ---------------------------------------------------------------------------------------------------------------
create function private.food_norm(p text) returns text
language sql immutable parallel safe set search_path = '' as $fn$
  select coalesce(string_agg(coalesce(
    -- aliases: keep equal to FOOD_SPELLING_ALIASES in packages/shared/src/food/food-norm.ts (a shared test checks)
    '{"aloo":"alu","aaloo":"alu","alo":"alu","daal":"dal","dhal":"dal","dahl":"dal","dhaal":"dal","panir":"paneer","paner":"paneer","gobhi":"gobi","gobhee":"gobi","chhole":"chole","chhola":"chole","choley":"chole","rajmah":"rajma","sabji":"sabzi","subzi":"sabzi","sabzee":"sabzi","parantha":"paratha","chapati":"roti","chapatti":"roti","phulka":"roti","biriyani":"biryani","briyani":"biryani","khichri":"khichdi","kichdi":"khichdi","kichri":"khichdi","idly":"idli","dosai":"dosa","dahi":"dahi","chai":"chai","chaay":"chai"}'::jsonb
      ->> w.word, w.word), ' ' order by w.n), '')
  from regexp_split_to_table(
    regexp_replace(
      replace(
        normalize(regexp_replace(
          normalize(lower(regexp_replace(normalize(coalesce(p, ''), nfc), '[İIı]', 'i', 'g') collate "und-x-icu"), nfd),
          '[̀-ͯ]', '', 'g'), nfc),
        'ß', 'ss'),
      '[-_/.,;:''’"()]+', ' ', 'g'),
    -- JavaScript's \s
    '[\t\n\v\f\r    -     　﻿]+') with ordinality as w(word, n)
  where w.word <> '';
$fn$;
revoke execute on function private.food_norm(text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- foods: kind ref and regions. usda/off/custom keep exactly their old rules.
-- ---------------------------------------------------------------------------------------------------------------
alter table public.foods drop constraint foods_kind_check;
alter table public.foods add constraint foods_kind_check check (kind in ('usda', 'off', 'custom', 'ref'));
alter table public.foods drop constraint foods_check;
alter table public.foods add constraint foods_check check (
  (kind = 'custom' and source_id is null and workspace_id is not null and owner_role is not null)
  or (kind in ('usda', 'off') and source_id is not null and workspace_id is null and owner_id is null and owner_role is null)
  or (kind = 'ref' and source_id ~ '^(sov-in|sov-br|sov-tr|taco|ifct|tbca|turkomp):[a-z0-9][a-z0-9-]{0,31}$'
    and workspace_id is null and owner_id is null and owner_role is null)
);
alter table public.foods add column regions text[] constraint foods_regions_check check (
  regions is null or (kind in ('ref', 'custom') and cardinality(regions) between 1 and 5 and array_position(regions, null) is null
    and array_to_string(regions, ',') ~ '^[A-Z]{2}(,[A-Z]{2}){0,4}$'));
create unique index foods_ref_source_idx on public.foods (source_id) where kind = 'ref';
create index foods_ref_name_norm_trgm_idx on public.foods using gin (private.food_norm(name) extensions.gin_trgm_ops)
  where kind = 'ref' and deleted_at is null;

-- Signed-in users read ref foods like usda/off (versions follow through food_versions_select).
alter policy foods_select on public.foods
  using (kind in ('usda', 'off', 'ref')
    or workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or (workspace_id = any ((select public.my_client_workspaces())::uuid[])
      and (owner_role = 'coach' or owner_id = (select auth.uid()))));

alter table public.food_versions drop constraint food_versions_license_check;
alter table public.food_versions add constraint food_versions_license_check
  check (license in ('usda_cc0', 'odbl', 'taco_cite', 'sovafit'));

-- ---------------------------------------------------------------------------------------------------------------
-- food_aliases
-- ---------------------------------------------------------------------------------------------------------------
create table public.food_aliases (
  id uuid primary key default gen_random_uuid(),
  food_id uuid not null references public.foods on delete cascade,
  alias text not null check (char_length(alias) between 1 and 80 and alias = btrim(alias)),
  norm text generated always as (private.food_norm(alias)) stored check (norm <> ''),
  lang text not null check (lang in ('en', 'hi', 'hi-Latn', 'pt', 'tr')),
  created_at timestamptz not null default now(),
  unique (food_id, norm)
);
create index food_aliases_norm_trgm_idx on public.food_aliases using gin (norm extensions.gin_trgm_ops);

-- At most 12 aliases per food.
create function private.food_aliases_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.food_aliases a where a.food_id = new.food_id) >= 12 then
    raise exception 'A food has at most 12 aliases.' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke execute on function private.food_aliases_limit() from public, anon, authenticated, service_role;
create trigger food_aliases_limit before insert or update of food_id on public.food_aliases
  for each row execute function private.food_aliases_limit();

revoke all on table public.food_aliases from anon, authenticated, service_role;
grant select on public.food_aliases to authenticated, service_role;
alter table public.food_aliases enable row level security;
-- An alias is visible with its food (the subquery runs the foods policies, two-step included, as the caller).
create policy food_aliases_select on public.food_aliases for select to authenticated
  using (exists (select 1 from public.foods f where f.id = food_aliases.food_id));

-- ---------------------------------------------------------------------------------------------------------------
-- food_region_prefs: country codes only (no GPS, no IP). Owner-only, so a coach never sees it (it can hint at ethnicity or
-- religion). One row per user; no row = no region = today's ranking. Goes with the account (cascade).
-- ---------------------------------------------------------------------------------------------------------------
create table public.food_region_prefs (
  user_id uuid primary key references auth.users on delete cascade,
  regions text[] not null check (cardinality(regions) between 1 and 3 and array_position(regions, null) is null
    and array_to_string(regions, ',') ~ '^[A-Z]{2}(,[A-Z]{2}){0,2}$'),
  updated_at timestamptz not null default now()
);
revoke all on table public.food_region_prefs from anon, authenticated, service_role;
grant select, insert, update, delete on public.food_region_prefs to authenticated;
alter table public.food_region_prefs enable row level security;
create policy food_region_prefs_own on public.food_region_prefs for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------------------------------------------
-- search_ref_foods(q, regions, limit): ref foods only, best first.
--   text score (max over the name and the aliases, all through food_norm): exact 3, prefix 2, every query word starts a word
--   1.5, else the share of query words found / 2, or trigram similarity / 2 when that is ≥ 0.3 (typos).
--   + 0.5 when p_regions (tidied like cleanRegions) overlaps the food's regions, + 0.2 Sovafit dish / 0.1 national table.
--   Null, empty or all-invalid p_regions = no boost at all (today's ranking). Regions only add to the score: no food is ever
--   left out for its region, and global (region-less) foods always stay.
-- SECURITY DEFINER so it can rate-limit (private.rate_take); it reads only kind = 'ref', not deleted (rows every signed-in user
-- can already select), never custom foods. 42501 not signed in, 22023 bad input, PT429 too many searches.
-- ---------------------------------------------------------------------------------------------------------------
create function public.search_ref_foods(p_q text, p_regions text[] default null, p_limit integer default 20)
returns table (food_id uuid, version_id uuid, name text, brand text, source_id text, regions text[], matched text, score numeric,
  kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fiber_g numeric, servings jsonb)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_q text;
  v_tokens text[];
  v_like text;
  v_regions text[];
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_q is null or char_length(p_q) > 100 then
    raise exception 'The search must be 1 to 100 characters.' using errcode = '22023';
  end if;
  if p_limit is null or p_limit not between 1 and 30 then
    raise exception 'Ask for 1 to 30 results.' using errcode = '22023';
  end if;
  if p_regions is not null and cardinality(p_regions) > 5 then
    raise exception 'At most 5 regions.' using errcode = '22023';
  end if;
  v_q := private.food_norm(p_q);
  if v_q = '' then
    return;
  end if;
  if not private.rate_take('ref_food_search:' || v_uid::text, interval '1 minute', 120) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many searches. Try again in a minute.';
  end if;
  v_tokens := (string_to_array(v_q, ' '))[1:10];
  v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  select array_agg(distinct r) into v_regions
    from (select upper(btrim(x)) as r from unnest(p_regions) x) c where c.r ~ '^[A-Z]{2}$';

  return query
  with texts as (
    select f.id as fid, private.food_norm(f.name) as n, f.name as txt
      from public.foods f where f.kind = 'ref' and f.deleted_at is null
    union all
    select a.food_id, a.norm, a.alias
      from public.food_aliases a join public.foods f on f.id = a.food_id
      where f.kind = 'ref' and f.deleted_at is null
  ),
  scored as (
    select t.fid, t.txt, case
        when t.n = v_q then 3
        when t.n like v_like || '%' then 2
        when h.hits = cardinality(v_tokens) then 1.5
        else greatest(h.hits::numeric / cardinality(v_tokens) / 2,
          case when s.sim >= 0.3 then s.sim / 2 else 0 end)
      end::numeric as ts
    from texts t
    cross join lateral (select count(*)::int as hits from unnest(v_tokens) tok
      where (' ' || t.n) like '% ' || replace(replace(replace(tok, '\', '\\'), '%', '\%'), '_', '\_') || '%') h
    cross join lateral (select extensions.similarity(t.n, v_q)::numeric as sim) s
  ),
  best as (
    select distinct on (sc.fid) sc.fid, sc.txt, sc.ts from scored sc where sc.ts > 0
    order by sc.fid, sc.ts desc, sc.txt
  )
  select f.id, v.id, f.name, f.brand, f.source_id, f.regions, b.txt,
    round(b.ts + case when v_regions is not null and f.regions && v_regions
      then 0.5 + case when f.source_id like 'sov-%' then 0.2 else 0.1 end else 0 end, 3),
    v.kcal, v.protein_g, v.carbs_g, v.fat_g, v.fiber_g, v.servings
  from best b
  join public.foods f on f.id = b.fid
  join public.food_versions v on v.id = f.current_version_id
  order by 8 desc, f.name, f.id
  limit p_limit;
end;
$$;
revoke execute on function public.search_ref_foods(text, text[], integer) from public, anon, authenticated, service_role;
grant execute on function public.search_ref_foods(text, text[], integer) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- add_meal_items: as in 20261212200000_n2_food_db.sql, with ref foods allowed (the one changed line is marked).
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.add_meal_items(p_meal_id uuid, p_items jsonb) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_meal public.meals;
  v_count integer;
  v_pos integer;
  v_ids uuid[] := '{}';
  v_id uuid;
  it jsonb;
  v_ver uuid;
  v_vals jsonb;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'Add 1 to 30 items.' using errcode = '22023';
  end if;
  select * into v_meal from public.meals where id = p_meal_id for update;
  if not found or v_meal.client_id <> v_uid or not public.is_client_in(v_meal.workspace_id, v_uid) then
    raise exception 'You cannot add to this meal.' using errcode = '42501';
  end if;
  if not private.rate_take('meal_items:' || v_uid::text, interval '1 minute', 120) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many food changes. Try again in a minute.';
  end if;
  select count(*), coalesce(max(position) + 1, 0) into v_count, v_pos from public.meal_items where meal_id = p_meal_id;
  if v_count + jsonb_array_length(p_items) > 30 then
    raise exception 'A meal holds at most 30 items.' using errcode = '54000';
  end if;
  for it in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(it) <> 'object' or jsonb_typeof(it -> 'serving_label') is distinct from 'string'
       or jsonb_typeof(it -> 'quantity') is distinct from 'number' then
      raise exception 'An item needs a food, serving and amount.' using errcode = '22023';
    end if;
    if it ? 'recipe_version_id' and jsonb_typeof(it -> 'recipe_version_id') <> 'null' then
      raise exception 'Recipes are not available yet.' using errcode = '0A000';
    end if;
    if jsonb_typeof(it -> 'food_version_id') is distinct from 'string'
       or (it ->> 'food_version_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'An item needs a food.' using errcode = '22023';
    end if;
    v_ver := (it ->> 'food_version_id')::uuid;
    if not exists (select 1 from public.food_versions fv join public.foods f on f.id = fv.food_id
      where fv.id = v_ver and f.deleted_at is null
        and (f.kind in ('usda', 'off', 'ref') -- changed: + 'ref'
          or (f.workspace_id = v_meal.workspace_id and (f.owner_role = 'coach' or f.owner_id = v_uid)))) then
      raise exception 'You cannot use this food.' using errcode = '42501';
    end if;
    v_vals := private.food_item_values(v_ver, it ->> 'serving_label', (it ->> 'quantity')::numeric);
    insert into public.meal_items (meal_id, workspace_id, client_id, position, food_version_id, name, brand, serving_label,
      quantity, grams, kcal, protein_g, carbs_g, fat_g, fiber_g)
    values (p_meal_id, v_meal.workspace_id, v_uid, v_pos, v_ver, v_vals ->> 'name', v_vals ->> 'brand',
      btrim(it ->> 'serving_label'), (it ->> 'quantity')::numeric, (v_vals ->> 'grams')::numeric,
      (v_vals ->> 'kcal')::numeric, (v_vals ->> 'protein')::numeric, (v_vals ->> 'carbs')::numeric,
      (v_vals ->> 'fat')::numeric, (v_vals ->> 'fiber')::numeric)
    returning id into v_id;
    v_ids := v_ids || v_id;
    v_pos := v_pos + 1;
  end loop;
  return v_ids;
end;
$$;
