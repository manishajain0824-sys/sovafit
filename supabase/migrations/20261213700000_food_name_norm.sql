-- Ref food search speed + USDA ref source ids (plan: sovafit-ops/plans/nutrition/regional-food-scope.md). Additive.
--
--  foods.name_norm   private.food_norm(name) for ref foods (null for usda/off/custom), stored so search no longer runs food_norm
--                    on every ref food per call. food_norm is immutable, so a generated column keeps it right on insert/update.
--                    Replaces the expression index foods_ref_name_norm_trgm_idx (same trigram GIN, now on the column).
--  search_ref_foods  same scoring, ranking, checks, grants and rate limit. Only change: the texts it scores are first narrowed
--                    with `n % q or n like any('%<word>%')`, which the trigram indexes on foods.name_norm and food_aliases.norm
--                    can answer. That filter keeps every text that could score > 0 (proof below), so results are identical.
--  foods_check       ref source ids may also be usda:<fdcId> (digits), for USDA foods imported as ref foods.
--
-- Why the filter loses nothing (a text with score 0 is dropped by `best` anyway):
--   exact (3) and prefix (2): n starts with q, so n contains q's first word        -> like '%<word>%'
--   word hits (1.5 or share): some query word starts a word of n, so n contains it  -> like '%<word>%'
--   typo: similarity(n, q) >= 0.3                                                  -> n % q, threshold pinned at 0.29 below
--         (0.29, not 0.3: the score compares similarity()::numeric, the operator compares the float4; 0.29 is a safe superset,
--          and pinning it means a caller's own pg_trgm.similarity_threshold cannot hide results).
-- Deploy BEFORE the ref food data import.

set local lock_timeout = '5s';

-- Stored results of private.food_norm now live in foods.name_norm and food_aliases.norm. A later migration that changes
-- food_norm (its spelling map or steps) must recompute both in the same migration (a row update recomputes generated columns):
--   update public.foods set name = name where kind = 'ref'; update public.food_aliases set alias = alias;
-- (the alias update fails on unique (food_id, norm) if the new map makes two aliases of a food equal: remove one first).
comment on function private.food_norm(text) is
  'Stored in foods.name_norm and food_aliases.norm (generated). After changing this function, recompute both in the same '
  'migration: update public.foods set name = name where kind = ''ref''; update public.food_aliases set alias = alias;';

-- Rewrites foods once (generated column); foods holds only cached usda/off and custom rows today, so this is quick.
alter table public.foods add column name_norm text
  generated always as (case when kind = 'ref' then private.food_norm(name) end) stored;
drop index public.foods_ref_name_norm_trgm_idx;
create index foods_ref_name_norm_trgm_idx on public.foods using gin (name_norm extensions.gin_trgm_ops)
  with (fastupdate = off) where kind = 'ref' and deleted_at is null;
-- No GIN pending list on either search index: ref foods and aliases are written only by migrations (rarely, in bulk), and a
-- pending list is scanned in full on every search and makes the planner price the index too high to use it.
alter index public.food_aliases_norm_trgm_idx set (fastupdate = off);

alter table public.foods drop constraint foods_check;
alter table public.foods add constraint foods_check check (
  (kind = 'custom' and source_id is null and workspace_id is not null and owner_role is not null)
  or (kind in ('usda', 'off') and source_id is not null and workspace_id is null and owner_id is null and owner_role is null)
  or (kind = 'ref' and source_id ~ '^((sov-in|sov-br|sov-tr|taco|ifct|tbca|turkomp):[a-z0-9][a-z0-9-]{0,31}|usda:[1-9][0-9]{0,9})$'
    and workspace_id is null and owner_id is null and owner_role is null)
);

-- ---------------------------------------------------------------------------------------------------------------
-- search_ref_foods: as in 20261213300000_regional_food_db.sql; changed lines are marked "changed".
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.search_ref_foods(p_q text, p_regions text[] default null, p_limit integer default 20)
returns table (food_id uuid, version_id uuid, name text, brand text, source_id text, regions text[], matched text, score numeric,
  kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fiber_g numeric, servings jsonb)
language plpgsql security definer set search_path = ''
set pg_trgm.similarity_threshold = '0.29' -- changed: pinned for the `%` pre-filter (see the top of this file)
set plan_cache_mode = 'force_custom_plan' -- changed: plan each call with the real query (see the top of this file)
set enable_seqscan = 'off' -- changed: use the trigram indexes (see the top of this file)
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_q text;
  v_tokens text[];
  v_like text;
  v_pats text[]; -- changed: '%<word>%' per query word, for the pre-filter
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
  select array_agg('%' || replace(replace(replace(tok, '\', '\\'), '%', '\%'), '_', '\_') || '%') into v_pats -- changed
    from unnest(v_tokens) tok;
  select array_agg(distinct r) into v_regions
    from (select upper(btrim(x)) as r from unnest(p_regions) x) c where c.r ~ '^[A-Z]{2}$';

  return query
  with texts as (
    select f.id as fid, f.name_norm as n, f.name as txt -- changed: stored name_norm
      from public.foods f where f.kind = 'ref' and f.deleted_at is null
        and (f.name_norm operator(extensions.%) v_q or f.name_norm like any (v_pats)) -- changed: pre-filter
    union all
    select a.food_id, a.norm, a.alias
      from public.food_aliases a join public.foods f on f.id = a.food_id
      where f.kind = 'ref' and f.deleted_at is null
        and (a.norm operator(extensions.%) v_q or a.norm like any (v_pats)) -- changed: pre-filter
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
-- create or replace keeps the grants; restated so this file alone shows them.
revoke execute on function public.search_ref_foods(text, text[], integer) from public, anon, authenticated, service_role;
grant execute on function public.search_ref_foods(text, text[], integer) to authenticated;
