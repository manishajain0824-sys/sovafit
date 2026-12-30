begin;
select plan(21);

-- 20261230100400_recipe_food_fat_words.sql: "fat free", "nonfat", "0%" (and "skim") are one word, so are "low fat" and
-- "lowfat", on both the typed text and the food's name, short name and grey detail line. Runs on the real ref foods.
select tests.create_user('rff-coach@t.local', 'Coach A') as coach \gset
select tests.create_workspace('RFF A', :'coach') as ws \gset

create function pg_temp.top(p_ws uuid, p_q text) returns text language sql as $$
  select r.short_name || ' | ' || r.detail from public.search_recipe_foods(p_ws, p_q) r where r.grp = 'everyday' order by r.pos limit 1
$$;

select ok((select p.prosecdef and p.proconfig @> array['search_path=""', 'enable_seqscan=off', 'plan_cache_mode=force_custom_plan']
    and not exists (select 1 from unnest(p.proconfig) c where c like 'pg_trgm.%')
  from pg_proc p where p.oid = 'public.search_recipe_foods(uuid, text, integer, integer)'::regprocedure),
  'still security definer with its pinned settings; no pg_trgm SET clause (hosted Supabase refuses one)');
select ok(has_function_privilege('authenticated', 'public.search_recipe_foods(uuid, text, integer, integer)', 'execute')
  and not has_function_privilege('anon', 'public.search_recipe_foods(uuid, text, integer, integer)', 'execute')
  and not has_function_privilege('authenticated', 'private.food_fat_words(text)', 'execute')
  and not has_function_privilege('anon', 'private.food_fat_words(text)', 'execute'),
  'only signed-in users call the search; nobody calls the helper');
select is(private.food_fat_words(private.food_norm('Fat-Free, non-fat, non fat, nonfat, 0% fat, 0%, skim')),
  'nonfat nonfat nonfat nonfat nonfat nonfat nonfat', 'every spelling of fat free is one word');
select is(private.food_fat_words(private.food_norm('Low Fat low-fat lowfat 10% part-skim')),
  'lowfat lowfat lowfat 10% part skim', 'low fat is one word; 10% and part-skim stay');

select tests.act_as(:'coach');
select is(pg_temp.top(:'ws', q), 'Greek yogurt, plain | nonfat', q)
  from unnest(array['Fat free greek yogurt', 'fat-free greek yogurt', 'non fat greek yogurt', 'nonfat greek yogurt',
    'fat-free yogurt', '0% greek yogurt', '0% fat greek yogurt']) q;
select is(pg_temp.top(:'ws', 'low fat cottage cheese'), 'Cottage cheese | low-fat, 2%', 'low fat cottage cheese');
select is(pg_temp.top(:'ws', 'lowfat greek yogurt'), 'Greek yogurt, plain | low-fat', 'lowfat greek yogurt');
select is(pg_temp.top(:'ws', 'low-fat greek yogurt'), 'Greek yogurt, plain | low-fat', 'low-fat greek yogurt');
select is(pg_temp.top(:'ws', 'greek yogurt'), 'Greek yogurt, plain | nonfat', 'greek yogurt: unchanged');
select is(pg_temp.top(:'ws', 'fat free milk'), 'Skim milk | fat-free', 'fat free milk: unchanged');
select is(pg_temp.top(:'ws', 'lean ground beef'), 'Ground beef, raw | 90% lean', 'lean ground beef: unchanged');
select is(pg_temp.top(:'ws', 'skinless chicken breast'), 'Chicken breast, raw | boneless, skinless', 'skinless chicken breast: unchanged');
-- The 0.29 threshold is set inside the search (no SET clause): the caller's own threshold neither changes the results
-- nor is changed by the search.
create function pg_temp.all_ids(p_ws uuid, p_q text, p_trgm text) returns text language plpgsql as $$
begin
  perform set_config('pg_trgm.similarity_threshold', p_trgm, true);
  return (select string_agg(r.grp || r.pos || ':' || r.food_id, ',' order by r.grp, r.pos)
    from public.search_recipe_foods(p_ws, p_q, 0, 30) r);
end;
$$;
select isnt(pg_temp.all_ids(:'ws', 'chiken brest', '0.3'), null, 'a misspelt search finds foods');
select is(pg_temp.all_ids(:'ws', 'chiken brest', '0.9'), pg_temp.all_ids(:'ws', 'chiken brest', '0.1'),
  'the caller''s similarity threshold does not change the results');
select is(current_setting('pg_trgm.similarity_threshold'), '0.1', 'the caller''s similarity threshold is put back');
reset role;

select * from finish();
rollback;
