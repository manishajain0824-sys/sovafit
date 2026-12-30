-- Coach recipe form, Add ingredient search (feedback/2026-12-30-recipe-form-ingredients, approved by Luis 30 Dec 2026).
-- Additive only: a new table, two private helpers and a new search function. search_ref_foods (the phone's Add food and
-- today's web recipe form) is NOT changed. No data is changed or deleted.
--  ref_food_labels      a short display name + grey detail line for curated ref foods (the USDA name stays the matching
--                       name), whether the food is an "everyday" food (its order in that group), and an optional unit
--                       word for its default serving. Filled only by migrations; read only through search_recipe_foods.
--  search_recipe_foods  the three groups of the Add ingredient page in one call:
--                         used      foods this workspace's coach recipes use (not deleted) + its coach pantry, that match
--                         everyday  everyday ref foods matching every searched word
--                         more      every other matching ref food, best first, paged (p_offset/p_limit) with more_total
--                       Each row: short_name + detail (curated, else the name split at its first comma; own foods: name +
--                       brand), the current version's numbers per 100 g and servings, and default_serving: the natural
--                       serving label of that version (1 medium, 1 large, 1 slice ...) or null for grams.
-- Deploy order: independent; the web page that calls search_recipe_foods comes in a later PR.

set local lock_timeout = '5s';
-- Loads pg_trgm in this session: until it is loaded, its settings below cannot be pinned on a function (permission denied).
select extensions.similarity('a', 'a');

-- ---------------------------------------------------------------------------------------------------------------
-- ref_food_labels
-- ---------------------------------------------------------------------------------------------------------------
create table public.ref_food_labels (
  food_id uuid primary key references public.foods on delete cascade,
  short_name text not null check (char_length(short_name) between 1 and 40 and short_name = btrim(short_name)),
  short_norm text generated always as (private.food_norm(short_name)) stored check (short_norm <> ''),
  detail text check (detail is null or (char_length(detail) between 1 and 80 and detail = btrim(detail))),
  -- Order inside EVERYDAY FOODS (smaller first); null = not an everyday food, only the short name is used.
  everyday smallint check (everyday is null or everyday between 1 and 9999),
  -- The default serving: the first serving label with this word ('medium', 'slice' ...); 'g' = grams; null = automatic.
  unit_word text check (unit_word is null or unit_word ~ '^[a-z]{1,20}$'),
  created_at timestamptz not null default now()
);
create index ref_food_labels_short_norm_trgm_idx on public.ref_food_labels using gin (short_norm extensions.gin_trgm_ops);

-- Labels are for ref foods only.
create function private.ref_food_labels_ref_only() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.foods f where f.id = new.food_id and f.kind = 'ref') then
    raise exception 'Labels are for reference foods only.' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke execute on function private.ref_food_labels_ref_only() from public, anon, authenticated, service_role;
create trigger ref_food_labels_ref_only before insert or update of food_id on public.ref_food_labels
  for each row execute function private.ref_food_labels_ref_only();

-- Read only through search_recipe_foods (security definer). RLS on and no policy: a direct read finds nothing.
revoke all on table public.ref_food_labels from public, anon, authenticated, service_role;
alter table public.ref_food_labels enable row level security;

-- ---------------------------------------------------------------------------------------------------------------
-- private.food_natural_serving: the serving a food is naturally counted in, or null (grams).
-- p_word given: the first serving whose label has that word ('g' = grams). Else the first of: medium, large, clove,
-- slice, piece, egg, fruit, fillet, breast, thigh, patty, stalk, link, small (that order), by whole word.
-- ---------------------------------------------------------------------------------------------------------------
create function private.food_natural_serving(p_servings jsonb, p_word text default null) returns text
language sql immutable parallel safe set search_path = '' as $$
  select case when p_word = 'g' then null else (
    select s.label
    from jsonb_array_elements(case when jsonb_typeof(p_servings) = 'array' then p_servings else '[]' end)
      with ordinality e(v, i)
    cross join lateral (select e.v ->> 'label' as label) s
    cross join lateral (select regexp_split_to_array(lower(coalesce(s.label, '')), '[^a-z]+') as words) w
    cross join lateral (select case when p_word is not null then case when p_word = any (w.words) then 1 end
      else (select min(array_position(array['medium', 'large', 'clove', 'slice', 'piece', 'egg', 'fruit', 'fillet',
        'breast', 'thigh', 'patty', 'stalk', 'link', 'small'], x)) from unnest(w.words) x) end as pr) p
    where p.pr is not null and s.label is not null
    order by p.pr, e.i
    limit 1) end
$$;
revoke execute on function private.food_natural_serving(jsonb, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- private.ref_food_fix_typos: the typo step of search_ref_foods (20261229210000), as a helper. A word of 4+ letters
-- that starts no word of any ref food name or alias is read as the closest word that does.
-- ---------------------------------------------------------------------------------------------------------------
create function private.ref_food_fix_typos(p_tokens text[]) returns text[]
language plpgsql stable set search_path = ''
set pg_trgm.word_similarity_threshold = '0.39'
set enable_seqscan = 'off'
as $$
declare
  v_tokens text[] := p_tokens;
  v_tok text;
  v_tok_like text;
  v_word text;
begin
  for i in 1 .. coalesce(cardinality(v_tokens), 0) loop
    v_tok := v_tokens[i];
    continue when char_length(v_tok) < 4;
    v_tok_like := replace(replace(replace(v_tok, '\', '\\'), '%', '\%'), '_', '\_');
    continue when exists (select 1 from public.foods f where f.kind = 'ref' and f.deleted_at is null
        and f.name_norm like '%' || v_tok_like || '%' and (' ' || f.name_norm) like '% ' || v_tok_like || '%')
      or exists (select 1 from public.food_aliases a join public.foods f on f.id = a.food_id
        where f.kind = 'ref' and f.deleted_at is null
          and a.norm like '%' || v_tok_like || '%' and (' ' || a.norm) like '% ' || v_tok_like || '%');
    v_word := null;
    select w.word into v_word
      from (
        select f.name_norm as n from public.foods f
          where f.kind = 'ref' and f.deleted_at is null and f.name_norm operator(extensions.%>) v_tok
        union all
        select a.norm from public.food_aliases a join public.foods f on f.id = a.food_id
          where f.kind = 'ref' and f.deleted_at is null and a.norm operator(extensions.%>) v_tok
      ) c
      cross join lateral unnest(string_to_array(c.n, ' ')) w(word)
      where extensions.similarity(w.word, v_tok) >= 0.4
      group by w.word
      order by extensions.similarity(w.word, v_tok) desc, count(*) desc, w.word
      limit 1;
    if v_word is not null then
      v_tokens[i] := v_word;
    end if;
  end loop;
  return v_tokens;
end;
$$;
revoke execute on function private.ref_food_fix_typos(text[]) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- public.search_recipe_foods
-- ---------------------------------------------------------------------------------------------------------------
create function public.search_recipe_foods(p_workspace_id uuid, p_q text, p_offset integer default 0,
  p_limit integer default 20)
returns table (grp text, pos integer, food_id uuid, version_id uuid, kind text, name text, short_name text, detail text,
  brand text, source_id text, kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fiber_g numeric,
  servings jsonb, default_serving text, more_total integer)
language plpgsql security definer set search_path = ''
set pg_trgm.similarity_threshold = '0.29'
set plan_cache_mode = 'force_custom_plan'
as $$
#variable_conflict use_column
declare
  c_used_max constant integer := 10;
  c_everyday_max constant integer := 6;
  v_uid uuid := (select auth.uid());
  v_q text;
  v_tokens text[];
  v_like text;
  v_pats text[];
  v_forms text[];
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  -- Coaches of this workspace only (two-step session included): "used before" is this workspace's data.
  if p_workspace_id is null or not (p_workspace_id = any ((select public.my_coach_workspaces())::uuid[])) then
    raise exception 'Only this workspace''s coaches can search its ingredients.' using errcode = '42501';
  end if;
  if p_q is null or char_length(p_q) > 100 then
    raise exception 'The search must be 1 to 100 characters.' using errcode = '22023';
  end if;
  if p_limit is null or p_limit not between 1 and 30 then
    raise exception 'Ask for 1 to 30 results.' using errcode = '22023';
  end if;
  if p_offset is null or p_offset not between 0 and 600 then
    raise exception 'Ask for results 0 to 600.' using errcode = '22023';
  end if;
  v_q := private.food_norm(p_q);
  if v_q = '' then
    return;
  end if;
  if not private.rate_take('recipe_food_search:' || v_uid::text, interval '1 minute', 120) then
    raise exception 'rate_limited' using errcode = 'PT429', hint = 'Too many searches. Try again in a minute.';
  end if;
  v_tokens := private.ref_food_fix_typos((string_to_array(v_q, ' '))[1:10]);
  v_q := array_to_string(v_tokens, ' ');
  v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  select array_agg('%' || replace(replace(replace(tok, '\', '\\'), '%', '\%'), '_', '\_') || '%') into v_pats
    from unnest(v_tokens) tok;
  select array_agg(tok || s) into v_forms from unnest(v_tokens) tok cross join unnest(array['', 's', 'es']) s;

  return query
  with
  -- Ref foods: scored as search_ref_foods (exact 3, prefix 2, every word 1.5, else part), plus the short names.
  texts as (
    select f.id as fid, f.name_norm as n
      from public.foods f where f.kind = 'ref' and f.deleted_at is null
        and (f.name_norm operator(extensions.%) v_q or f.name_norm like any (v_pats))
    union all
    select a.food_id, a.norm
      from public.food_aliases a join public.foods f on f.id = a.food_id
      where f.kind = 'ref' and f.deleted_at is null
        and (a.norm operator(extensions.%) v_q or a.norm like any (v_pats))
    union all
    select l.food_id, l.short_norm
      from public.ref_food_labels l join public.foods f on f.id = l.food_id
      where f.kind = 'ref' and f.deleted_at is null
        and (l.short_norm operator(extensions.%) v_q or l.short_norm like any (v_pats))
  ),
  scored as (
    select t.fid, case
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
    select sc.fid, max(sc.ts) as ts from scored sc where sc.ts > 0 group by sc.fid
  ),
  -- Plain raw foods: the same rule as search_ref_foods; the best 3 score at least 2.5.
  plain as (
    select f.id as fid, row_number() over (order by
        h.head desc,
        (' ' || f.name_norm || ' ') like '% whole %' desc,
        (' ' || f.name_norm || ' ') ~ ' (baby|frozen|dried|canned|exposed|added) ',
        cardinality(string_to_array(f.name_norm, ' ')), f.name, f.id) as ppos
    from best b
    join public.foods f on f.id = b.fid
    cross join lateral (select coalesce(bool_and(w.word = any (v_forms)), false) as head
      from unnest(string_to_array(private.food_norm(split_part(f.name, ',', 1)), ' ')) w(word)) h
    where (' ' || f.name_norm || ' ') like '% raw %'
      and (' ' || f.name_norm || ' ') not like '% from raw %'
      and (' ' || f.name_norm || ' ') not like '% salad %'
      and not exists (select 1 from unnest(v_tokens) tok
        where not string_to_array(f.name_norm, ' ') && array[tok, tok || 's', tok || 'es'])
      and (h.head or exists (select 1 from unnest(string_to_array(f.name, ',')) part
        where private.food_norm(part) = any (array[v_q, v_q || 's', v_q || 'es'])))
  ),
  refs as (
    select b.fid, b.ts, case when p.ppos <= 3 then greatest(b.ts, 2.5) else b.ts end as score, p.ppos
    from best b left join plain p on p.fid = b.fid and p.ppos <= 3
  ),
  -- This workspace's own foods: ingredients of its coach recipes (not deleted) and its coach pantry. A client's own
  -- food or another workspace's food never qualifies, even if a recipe points at it.
  ws_foods as (
    select fv.food_id as fid, max(r.updated_at) as last_used
    from public.recipes r
    join public.recipe_ingredients ri on ri.recipe_id = r.id
    join public.food_versions fv on fv.id = ri.food_version_id
    where r.workspace_id = p_workspace_id and r.owner_role = 'coach' and r.deleted_at is null
    group by fv.food_id
    union all
    select f.id, null::timestamptz from public.foods f
    where f.kind = 'custom' and f.workspace_id = p_workspace_id and f.owner_role = 'coach' and f.deleted_at is null
  ),
  used as (
    select f.id as fid, row_number() over (order by m.score desc, w.last_used desc nulls last, f.name, f.id)::integer as upos
    from (select fid, max(last_used) as last_used from ws_foods group by fid) w
    join public.foods f on f.id = w.fid
    left join public.ref_food_labels l on l.food_id = f.id
    cross join lateral (select coalesce(f.name_norm, private.food_norm(f.name)) as n) nn
    cross join lateral (select greatest(
        coalesce((select rf.score from refs rf where rf.fid = f.id), 0),
        case when (select count(*) from unnest(v_tokens) tok
            where (' ' || nn.n || ' ' || coalesce(l.short_norm, '')) like '% ' || replace(replace(replace(tok, '\', '\\'), '%', '\%'), '_', '\_') || '%')
          = cardinality(v_tokens) then 1.5
          when extensions.similarity(nn.n, v_q) >= 0.4 then 1 else 0 end) as score) m
    where f.deleted_at is null and f.current_version_id is not null and m.score >= 1
      and (f.kind in ('usda', 'off', 'ref')
        or (f.kind = 'custom' and f.workspace_id = p_workspace_id and f.owner_role = 'coach'))
  ),
  used_top as (select * from used where upos <= c_used_max),
  -- Everyday: the curated order decides among equal matches (no raw boost here, so cooked rice can lead).
  everyday as (
    select rf.fid, row_number() over (order by rf.ts desc, l.everyday, rf.fid)::integer as epos
    from refs rf join public.ref_food_labels l on l.food_id = rf.fid
    where l.everyday is not null and rf.ts >= 1 and not exists (select 1 from used_top u where u.fid = rf.fid)
  ),
  everyday_top as (select * from everyday where epos <= c_everyday_max),
  more as (
    select rf.fid, row_number() over (order by rf.score desc, rf.ppos nulls last, f.name, f.id)::integer as mpos,
      count(*) over ()::integer as total
    from refs rf join public.foods f on f.id = rf.fid
    where not exists (select 1 from used_top u where u.fid = rf.fid)
      and not exists (select 1 from everyday_top e where e.fid = rf.fid)
  ),
  picked as (
    select 'used'::text as g, u.fid, u.upos as p, null::integer as total from used_top u where p_offset = 0
    union all
    select 'everyday', e.fid, e.epos, null from everyday_top e where p_offset = 0
    union all
    select 'more', m.fid, m.mpos - p_offset, m.total from more m where m.mpos > p_offset and m.mpos <= p_offset + p_limit
  )
  select pk.g, pk.p, f.id, v.id, f.kind, f.name,
    coalesce(l.short_name, case when f.kind = 'custom' then f.name else btrim(split_part(f.name, ',', 1)) end),
    coalesce(l.detail, case when f.kind = 'custom' then f.brand else nullif(btrim(regexp_replace(
      substr(f.name, char_length(split_part(f.name, ',', 1)) + 2),
      '\s*\(Includes foods for USDA''s Food Distribution Program\)', '', 'i')), '') end),
    f.brand, f.source_id, v.kcal, v.protein_g, v.carbs_g, v.fat_g, v.fiber_g, v.servings,
    private.food_natural_serving(v.servings, l.unit_word), pk.total
  from picked pk
  join public.foods f on f.id = pk.fid
  join public.food_versions v on v.id = f.current_version_id
  left join public.ref_food_labels l on l.food_id = f.id
  order by case pk.g when 'used' then 0 when 'everyday' then 1 else 2 end, pk.p;
end;
$$;
revoke execute on function public.search_recipe_foods(uuid, text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.search_recipe_foods(uuid, text, integer, integer) to authenticated;
