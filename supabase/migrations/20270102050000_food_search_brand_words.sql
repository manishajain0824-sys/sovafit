-- Food search: a brand word is never read as a food word ("eggos" is not "egg", "quest" is not "queso"), and for two or
-- more words a row that matches only a corrected word is not listed. Replaces only the body of search_ref_foods
-- (20261229210000_ingredient_search_rank.sql): same signature, return columns, checks, rate limit, definer,
-- search_path and grants; the two pg_trgm thresholds move from function settings into the body (hosted rule).
-- No table, index or data change.

set local lock_timeout = '5s';
-- Loads pg_trgm in this session: until it is loaded, its settings below cannot be pinned on the function (permission denied).
select extensions.similarity('a', 'a');

create or replace function public.search_ref_foods(p_q text, p_regions text[] default null, p_limit integer default 20)
returns table (food_id uuid, version_id uuid, name text, brand text, source_id text, regions text[], matched text, score numeric,
  kcal numeric, protein_g numeric, carbs_g numeric, fat_g numeric, fiber_g numeric, servings jsonb)
language plpgsql security definer set search_path = ''
set plan_cache_mode = 'force_custom_plan'
set enable_seqscan = 'off'
as $$
#variable_conflict use_column
declare
  v_uid uuid := (select auth.uid());
  v_q text;
  v_tokens text[];
  v_like text;
  v_pats text[];
  v_regions text[];
  v_tok text;
  v_tok_like text;
  v_word text;
  v_forms text[];
  v_typed text[]; -- the words read as typed (not corrected)
  v_trgm text;
  v_word_trgm text;
  -- Brand names that sit close to a food word; without this the typo step rewrites them.
  c_brand_words constant text[] := array['eggo', 'eggos', 'quest', 'cheerios', 'haldiram', 'parle'];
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
  -- The trigram thresholds: set here and put back after the query. Hosted Supabase refuses them as function settings.
  v_trgm := current_setting('pg_trgm.similarity_threshold', true);
  v_word_trgm := current_setting('pg_trgm.word_similarity_threshold', true);
  perform set_config('pg_trgm.similarity_threshold', '0.29', true);
  perform set_config('pg_trgm.word_similarity_threshold', '0.39', true); -- for the typo lookup below
  -- Typo: a word of 4+ letters that starts no word of any ref food name or alias is read as the closest word that does
  -- (word by word, so a long name is found as easily as a short one). Everything below then runs on the corrected words.
  v_typed := v_tokens;
  for i in 1 .. cardinality(v_tokens) loop
    v_tok := v_tokens[i];
    continue when char_length(v_tok) < 4 or v_tok = any (c_brand_words);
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
      v_typed := array_remove(v_typed, v_tok);
      v_q := array_to_string(v_tokens, ' ');
    end if;
  end loop;
  v_like := replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_');
  select array_agg('%' || replace(replace(replace(tok, '\', '\\'), '%', '\%'), '_', '\_') || '%') into v_pats
    from unnest(v_tokens) tok;
  select array_agg(tok || s) into v_forms from unnest(v_tokens) tok cross join unnest(array['', 's', 'es']) s;
  select array_agg(distinct r) into v_regions
    from (select upper(btrim(x)) as r from unnest(p_regions) x) c where c.r ~ '^[A-Z]{2}$';

  return query
  with texts as (
    select f.id as fid, f.name_norm as n, f.name as txt
      from public.foods f where f.kind = 'ref' and f.deleted_at is null
        and (f.name_norm operator(extensions.%) v_q or f.name_norm like any (v_pats))
    union all
    select a.food_id, a.norm, a.alias
      from public.food_aliases a join public.foods f on f.id = a.food_id
      where f.kind = 'ref' and f.deleted_at is null
        and (a.norm operator(extensions.%) v_q or a.norm like any (v_pats))
  ),
  scored as (
    select t.fid, t.txt, case
        when cardinality(v_tokens) > 1 and cardinality(v_typed) < cardinality(v_tokens) and h.hits < cardinality(v_tokens)
          and not exists (select 1 from unnest(v_typed) tok
            where (' ' || t.n) like '% ' || replace(replace(replace(tok, '\', '\\'), '%', '\%'), '_', '\_') || '%') then 0
        when t.n = v_q then 3
        when t.n like v_like || '%' then 2
        when h.hits = cardinality(v_tokens) then 1.5
        else greatest(h.hits::numeric / cardinality(v_tokens) / 2,
          case when s.sim >= 0.3 and not v_tokens && c_brand_words then s.sim / 2 else 0 end)
      end::numeric as ts
    from texts t
    cross join lateral (select count(*)::int as hits from unnest(v_tokens) tok
      where (' ' || t.n) like '% ' || replace(replace(replace(tok, '\', '\\'), '%', '\%'), '_', '\_') || '%') h
    cross join lateral (select extensions.similarity(t.n, v_q)::numeric as sim) s
  ),
  best as (
    select distinct on (sc.fid) sc.fid, sc.txt, sc.ts from scored sc where sc.ts > 0
    order by sc.fid, sc.ts desc, sc.txt
  ),
  -- Plain food: named raw (not a dish made "from raw", not a salad), every searched word is a whole word of the name (or
  -- its plural), and the food is that thing: the words before the first comma are all searched words ("Onions, raw"), or
  -- one comma part is exactly the search ("Squash, zucchini, raw"; not "Nuts, coconut milk, raw" for milk). The best 3 go above the dishes; only 3, so dishes stay in a short list when logging.
  plain as (
    select f.id as fid, row_number() over (order by
        h.head desc,
        (' ' || f.name_norm || ' ') like '% whole %' desc,
        (' ' || f.name_norm || ' ') ~ ' (baby|frozen|dried|canned|exposed|added) ',
        cardinality(string_to_array(f.name_norm, ' ')), f.name, f.id) as pos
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
  )
  select f.id, v.id, f.name, f.brand, f.source_id, f.regions, b.txt,
    round(case when p.pos <= 3 then greatest(b.ts, 2.5) else b.ts end + case when v_regions is not null and f.regions && v_regions
      then 0.5 + case when f.source_id like 'sov-%' then 0.2 else 0.1 end else 0 end, 3),
    v.kcal, v.protein_g, v.carbs_g, v.fat_g, v.fiber_g, v.servings
  from best b
  join public.foods f on f.id = b.fid
  join public.food_versions v on v.id = f.current_version_id
  left join plain p on p.fid = b.fid and p.pos <= 3
  order by 8 desc, p.pos, f.name, f.id
  limit p_limit;
  perform set_config('pg_trgm.similarity_threshold', coalesce(nullif(v_trgm, ''), '0.3'), true);
  perform set_config('pg_trgm.word_similarity_threshold', coalesce(nullif(v_word_trgm, ''), '0.6'), true);
end;
$$;
-- create or replace keeps the grants; restated so this file alone shows them.
revoke execute on function public.search_ref_foods(text, text[], integer) from public, anon, authenticated, service_role;
grant execute on function public.search_ref_foods(text, text[], integer) to authenticated;
