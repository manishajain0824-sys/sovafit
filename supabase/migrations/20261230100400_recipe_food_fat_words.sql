-- Coach recipe form search: "fat free", "fat-free", "nonfat", "non fat", "0%", "0% fat" and "skim" are one word, and so
-- are "low fat", "low-fat" and "lowfat", on both the typed text and each food's name, short name and grey detail line.
-- The grey detail line now counts for matching. search_recipe_foods keeps its settings (the 0.29 similarity threshold is
-- set inside the body, as in 20261230100300) and grants.
-- Deploy order: after 20261230100300, before the web change.

set local lock_timeout = '5s';

-- Takes text already through private.food_norm (so hyphens are spaces). "part skim" is not fat free and stays.
create function private.food_fat_words(p text) returns text
language sql immutable parallel safe set search_path = ''
as $$
  select regexp_replace(regexp_replace(p,
    '(?<![^ ])(fat free|non fat|0% fat|0%|(?<!part )skim)(?![^ ])', 'nonfat', 'g'),
    '(?<![^ ])low fat(?![^ ])', 'lowfat', 'g')
$$;
revoke execute on function private.food_fat_words(text) from public, anon, authenticated, service_role;

create or replace function public.search_recipe_foods(p_workspace_id uuid, p_q text, p_offset integer default 0,
  p_limit integer default 20)
returns table (grp text, pos integer, food_id uuid, version_id uuid, kind text, name text, short_name text, detail text,
  brand text, source_id text, kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fiber_g numeric,
  servings jsonb, default_serving text, more_total integer)
language plpgsql security definer set search_path = ''
set plan_cache_mode = 'force_custom_plan'
set enable_seqscan = 'off'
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
  v_trgm text;
begin
  if v_uid is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  -- Coaches of this workspace only (two-step session included): "used before" is this workspace's data.
  if p_workspace_id is null or not public.is_coach_of(p_workspace_id) then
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
  -- From here on every spelling of "fat free" and "low fat" is one word, as in the texts it is matched against.
  v_q := private.food_fat_words(array_to_string(v_tokens, ' '));
  v_tokens := string_to_array(v_q, ' ');
  v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  select array_agg('%' || replace(replace(replace(tok, '\', '\\'), '%', '\%'), '_', '\_') || '%') into v_pats
    from unnest(v_tokens) tok;
  -- The other spellings must be found too, when the fat word is all there is to go on.
  if 'nonfat' = any (v_tokens) then
    v_pats := v_pats || array['%fat free%', '%non fat%', '%skim%'];
  end if;
  if 'lowfat' = any (v_tokens) then
    v_pats := v_pats || array['%low fat%'];
  end if;
  select array_agg(tok || s) into v_forms from unnest(v_tokens) tok cross join unnest(array['', 's', 'es']) s;

  -- pg_trgm's % below matches at similarity 0.29. Set here and put back after the query (what a function SET clause
  -- did): hosted Supabase refuses a SET clause for an extension's setting when the function is created.
  v_trgm := current_setting('pg_trgm.similarity_threshold', true);
  perform set_config('pg_trgm.similarity_threshold', '0.29', true);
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
    union all
    -- The short name with its grey detail line ("Greek yogurt, plain" + "nonfat").
    select l.food_id, l.short_norm || ' ' || private.food_norm(l.detail)
      from public.ref_food_labels l join public.foods f on f.id = l.food_id
      where f.kind = 'ref' and f.deleted_at is null and l.detail is not null
        and private.food_fat_words(l.short_norm || ' ' || private.food_norm(l.detail)) like any (v_pats)
  ),
  scored as (
    select t.fid, case
        when t.n = v_q then 3
        when t.n like v_like || '%' then 2
        when h.hits = cardinality(v_tokens) then 1.5
        else greatest(h.hits::numeric / cardinality(v_tokens) / 2,
          case when s.sim >= 0.3 then s.sim / 2 else 0 end)
      end::numeric as ts
    from (select fid, private.food_fat_words(n) as n from texts) t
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
    cross join lateral (select private.food_fat_words(f.name_norm) as n) c
    cross join lateral (select coalesce(bool_and(w.word = any (v_forms)), false) as head
      from unnest(string_to_array(private.food_norm(split_part(f.name, ',', 1)), ' ')) w(word)) h
    where (' ' || f.name_norm || ' ') like '% raw %'
      and (' ' || f.name_norm || ' ') not like '% from raw %'
      and (' ' || f.name_norm || ' ') not like '% salad %'
      and not exists (select 1 from unnest(v_tokens) tok
        where not string_to_array(c.n, ' ') && array[tok, tok || 's', tok || 'es'])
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
    cross join lateral (select private.food_fat_words(coalesce(f.name_norm, private.food_norm(f.name))) as n) nn
    cross join lateral (select private.food_fat_words(nn.n || ' ' || coalesce(l.short_norm, '') || ' '
      || private.food_norm(coalesce(l.detail, f.brand))) as n) al
    cross join lateral (select greatest(
        coalesce((select rf.score from refs rf where rf.fid = f.id), 0),
        case when (select count(*) from unnest(v_tokens) tok
            where (' ' || al.n) like '% ' || replace(replace(replace(tok, '\', '\\'), '%', '\%'), '_', '\_') || '%')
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
    select rf.fid, row_number() over (order by
        -- An exact name first. Every other match on whole or starting words counts as equal (a hidden alias must not
        -- lift a dish over a plain food); near-spellings stay after them.
        case when rf.score >= 3 then 3 when rf.score >= 1.5 then 1.5 else rf.score end desc,
        -- Among equal matches: names that start with what was typed, then plain raw/cooked foods, then A to Z.
        (private.food_fat_words(f.name_norm) like v_like || '%'
          or coalesce(private.food_fat_words(l.short_norm) like v_like || '%', false)) desc,
        ((' ' || f.name_norm || ' ') ~ ' (raw|cooked) ' and (' ' || f.name_norm || ' ') !~ ' (from raw|salad|breaded|coated|fried) ') desc,
        rf.ppos nulls last, f.name, f.id)::integer as mpos,
      count(*) over ()::integer as total
    from refs rf join public.foods f on f.id = rf.fid
    left join public.ref_food_labels l on l.food_id = rf.fid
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
    coalesce(l.detail, case when f.kind = 'custom' then f.brand else coalesce(nullif(btrim(regexp_replace(
      substr(f.name, char_length(split_part(f.name, ',', 1)) + 2),
      '\s*\(Includes foods for USDA''s Food Distribution Program\)', '', 'i')), ''), f.brand) end),
    f.brand, f.source_id, v.kcal, v.protein_g, v.carbs_g, v.fat_g, v.fiber_g, v.servings,
    private.food_natural_serving(v.servings, l.unit_word), pk.total
  from picked pk
  join public.foods f on f.id = pk.fid
  join public.food_versions v on v.id = f.current_version_id
  left join public.ref_food_labels l on l.food_id = f.id
  order by case pk.g when 'used' then 0 when 'everyday' then 1 else 2 end, pk.p;
  perform set_config('pg_trgm.similarity_threshold', coalesce(nullif(v_trgm, ''), '0.3'), true);
end;
$$;
revoke execute on function public.search_recipe_foods(uuid, text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.search_recipe_foods(uuid, text, integer, integer) to authenticated;
