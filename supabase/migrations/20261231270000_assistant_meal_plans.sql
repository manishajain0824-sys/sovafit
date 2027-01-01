-- The coach assistant (Sova) builds, assigns and ends meal plans (design spec, section 2 item 20): what it reads for
-- the cards, and the two writes behind the coach's Confirm press. Only adds five functions. Deploy order: this
-- migration (after 20261231250000), then assistant-proxy, then the website; the old website never calls any of it.
--
--   assistant_meal_recipes      the coach's recipes with their numbers and ingredient names (the browser picks from them)
--   assistant_meal_foods        plain foods from the food database by name, and this workspace's own
--   assistant_meal_clients      for the cards only, never for the model: a client's lowest calories as the coach set
--                               them, what their food notes leave out, and their meal plans from today
--   assistant_assign_meal_plan  saves the draft to the coach's meal plans and gives it to the chosen clients
--   assistant_end_meal_plan     ends one client's plan today; the plan stays in the library (nothing is ever deleted)
--
-- All need Sova for this workspace now (two-step sign-in included). The writes run as the coach (security invoker):
-- save_meal_plan, assign_meal_plan and end_meal_plan keep their own rules. On top of those, at the press of Confirm:
--   * a client who has turned Sova off: nothing is written, and the answer names them;
--   * a client whose lowest calories, food notes or plans changed since the card was drawn (`mark`): nothing is
--     written, and the answer names them, so the coach never confirms a card that no longer tells the truth;
--   * the start has not passed.
-- All or nothing, and safe to send again: the plan's id is made with the card, and a client who already has this plan
-- for these days is not given it twice (assign_meal_plan on its own would end it and start another).
set lock_timeout = '5s';

create function public.assistant_meal_recipes(p_workspace uuid)
returns table (recipe_id uuid, version_id uuid, name text, categories text[], kcal numeric, protein_g numeric,
  carbs_g numeric, fat_g numeric, ingredients jsonb)
language plpgsql stable security invoker set search_path = '' as $$
#variable_conflict use_column
begin
  if p_workspace is null or public.my_assistant_workspace() is distinct from p_workspace then
    raise exception 'no_access' using errcode = '42501';
  end if;
  return query
    select r.id, v.id, r.name, r.categories, v.kcal, v.protein_g, v.carbs_g, v.fat_g,
      -- Null: no ingredient list, so nobody can say what is in it. A packaged or coach-made food hides its own contents.
      (select jsonb_agg(jsonb_build_object('name', i.name, 'packaged', i.brand is not null or f.kind in ('off', 'custom')) order by i.position)
        from public.recipe_ingredients i
        join public.food_versions fv on fv.id = i.food_version_id
        join public.foods f on f.id = fv.food_id
        where i.recipe_id = r.id)
    from public.recipes r
    join public.recipe_versions v on v.id = r.current_version_id
    where r.workspace_id = p_workspace and r.owner_role = 'coach' and r.deleted_at is null
    order by r.name, r.id
    limit 500;
end;
$$;
comment on function public.assistant_meal_recipes(uuid) is
  'Sova: the coach''s own recipes, per serving, with ingredient names (null = no list). Up to 500.';

-- Security definer only for ref_food_labels and the food name helper, which no role reads directly.
create function public.assistant_meal_foods(p_workspace uuid, p_names text[])
returns table (asked text, food_id uuid, version_id uuid, name text, own boolean, serving_label text, kcal numeric,
  protein_g numeric, carbs_g numeric, fat_g numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if p_workspace is null or public.my_assistant_workspace() is distinct from p_workspace then
    raise exception 'no_access' using errcode = '42501';
  end if;
  if p_names is null or cardinality(p_names) not between 1 and 8
    or exists (select 1 from unnest(p_names) n where n is null or char_length(n) > 60) then
    raise exception 'Ask for 1 to 8 foods' using errcode = '22023';
  end if;
  return query
    select q.raw, hit.fid, hit.vid, hit.label, hit.is_own, s.label, round(hit.kcal * s.grams / 100),
      round(hit.protein * s.grams / 100, 1), round(hit.carbs * s.grams / 100, 1), round(hit.fat * s.grams / 100, 1)
    from (select n as raw, private.food_norm(n) as q from unnest(p_names) n) q
    cross join lateral (
      select f.id as fid, v.id as vid, f.kind = 'custom' as is_own, v.servings, v.kcal, v.protein_g as protein,
        v.carbs_g as carbs, v.fat_g as fat,
        left(coalesce(l.short_name || coalesce(', ' || l.detail, ''), v.name), 120) as label
      from public.foods f
      join public.food_versions v on v.id = f.current_version_id
      left join public.ref_food_labels l on l.food_id = f.id
      -- name_norm is stored for the shared foods only.
      cross join lateral (select coalesce(f.name_norm, private.food_norm(f.name)) as full_name) w0
      cross join lateral (select coalesce(l.short_norm, w0.full_name) as n) t
      where q.q <> '' and f.deleted_at is null
        and (f.kind = 'ref' or (f.kind = 'custom' and f.workspace_id = p_workspace and f.owner_role = 'coach'))
        -- Every word the coach used starts a word of the food's name ("bananas" also finds "banana").
        and not exists (select 1 from unnest(string_to_array(q.q, ' ')) w
          where position(' ' || regexp_replace(w, '(?<=...)s$', '') in ' ' || t.n || ' ' || w0.full_name) = 0)
      order by t.n in (q.q, regexp_replace(q.q, 's$', ''), q.q || 's') desc, f.kind = 'ref' desc, l.everyday nulls last, char_length(t.n), f.id
      limit 5
    ) hit
    -- Its usual serving (1 medium); else the first one of a sensible size (an ounce of almonds, not a cup); else 100 g.
    left join lateral (
      select e.v ->> 'label' as label, (e.v ->> 'grams')::numeric as grams
      from jsonb_array_elements(case when jsonb_typeof(hit.servings) = 'array' then hit.servings else '[]' end) with ordinality e(v, n)
      order by e.v ->> 'label' = private.food_natural_serving(hit.servings) desc nulls last,
        hit.kcal * (e.v ->> 'grams')::numeric / 100 between 25 and 400 desc, e.n
      limit 1
    ) one on true
    cross join lateral (select coalesce(one.label, '100 g') as label, coalesce(one.grams, 100) as grams) s;
end;
$$;
comment on function public.assistant_meal_foods(uuid, text[]) is
  'Sova: up to 5 plain foods (or the workspace''s own) for each of up to 8 names, in their usual serving.';

create function public.assistant_meal_clients(p_workspace uuid, p_clients uuid[])
returns table (client_id uuid, min_calories numeric, diet text[], cannot_eat text[], cannot_eat_own text[],
  leave_out text[], leave_out_own text[], runs jsonb, mark text)
language plpgsql stable security invoker set search_path = '' as $$
#variable_conflict use_column
begin
  if p_workspace is null or public.my_assistant_workspace() is distinct from p_workspace then
    raise exception 'no_access' using errcode = '42501';
  end if;
  if p_clients is null or cardinality(p_clients) not between 1 and 20 then
    raise exception 'Choose 1 to 20 clients' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_clients) c where public.assistant_client_allowed(p_workspace, c) is not true) then
    raise exception 'client_not_allowed' using errcode = '42501';
  end if;
  return query
    select c.id, t.min_calories, coalesce(n.diet, '{}'), coalesce(n.cannot_eat, '{}'), coalesce(n.cannot_eat_own, '{}'),
      coalesce(n.leave_out, '{}'), coalesce(n.leave_out_own, '{}'), r.runs,
      md5(concat_ws('|', t.min_calories, n.diet, n.cannot_eat, n.cannot_eat_own, n.leave_out, n.leave_out_own, r.runs))
    from (select distinct id from unnest(p_clients) id) c
    left join public.nutrition_targets t on t.workspace_id = p_workspace and t.client_id = c.id
    left join public.client_food_notes n on n.workspace_id = p_workspace and n.client_id = c.id
    cross join lateral (
      select coalesce(jsonb_agg(jsonb_build_object('assignment_id', a.id, 'plan_id', a.plan_id, 'name', p.name,
        'starts_on', a.starts_on, 'ends_on', a.ends_on) order by a.starts_on, a.id), '[]'::jsonb) as runs
      from public.client_meal_plans a
      join public.meal_plans p on p.id = a.plan_id
      where a.workspace_id = p_workspace and a.client_id = c.id
        and a.ends_on >= greatest(a.starts_on, current_date - 1)
    ) r;
end;
$$;
comment on function public.assistant_meal_clients(uuid, uuid[]) is
  'Sova''s meal cards (never sent to the model): each client''s lowest calories, what their food notes leave out, and '
  'their meal plans from yesterday on. `mark` changes when any of it does.';

create function public.assistant_assign_meal_plan(p_workspace uuid, p_plan jsonb, p_clients jsonb, p_starts_on date, p_weeks integer)
returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_id uuid := (p_plan ->> 'id')::uuid;
  v_ids uuid[];
  v_off uuid[];
  v_todo uuid[];
  v_changed uuid[];
begin
  if p_workspace is null or public.my_assistant_workspace() is distinct from p_workspace then
    raise exception 'no_access' using errcode = '42501';
  end if;
  if v_id is null or (p_plan ->> 'workspace_id')::uuid is distinct from p_workspace
    or jsonb_typeof(p_clients) is distinct from 'array' or p_starts_on is null or p_weeks is null then
    raise exception 'A plan, its clients, a start and a length are required' using errcode = '22004';
  end if;
  if jsonb_array_length(p_clients) not between 1 and 20 then
    raise exception 'Choose 1 to 20 clients' using errcode = '22023';
  end if;
  select array_agg(distinct c.client_id) into v_ids
  from jsonb_to_recordset(p_clients) as c(client_id uuid, mark text)
  where c.client_id is not null and c.mark is not null;
  if coalesce(cardinality(v_ids), 0) <> jsonb_array_length(p_clients) then
    raise exception 'Each client is chosen once, as the card showed them' using errcode = '22023';
  end if;
  if p_starts_on < current_date - 1 then
    raise exception 'That day has passed' using errcode = '22023', hint = 'past_day';
  end if;

  -- Two presses at the same moment wait for each other; the second finds the first one's rows.
  perform pg_advisory_xact_lock(hashtextextended('assistant_assign_meal_plan:' || v_id::text, 0));

  v_off := public.assistant_ids_off(p_workspace, v_ids);
  if cardinality(v_off) > 0 then
    return jsonb_build_object('status', 'off', 'off', to_jsonb(v_off));
  end if;

  -- Who does not have exactly this yet: a retry after a lost answer finds them all done.
  select coalesce(array_agg(c order by c), '{}') into v_todo from unnest(v_ids) c
  where not exists (select 1 from public.client_meal_plans a
    where a.workspace_id = p_workspace and a.client_id = c and a.plan_id = v_id and a.status = 'active'
      and a.starts_on = p_starts_on and a.ends_on = p_starts_on + p_weeks * 7 - 1);
  if cardinality(v_todo) = 0 then
    return '{"status": "assigned"}'::jsonb;
  end if;

  select array_agg(now.client_id) into v_changed
  from public.assistant_meal_clients(p_workspace, v_todo) now
  join jsonb_to_recordset(p_clients) as seen(client_id uuid, mark text) on seen.client_id = now.client_id
  where seen.mark <> now.mark;
  if cardinality(v_changed) > 0 then
    return jsonb_build_object('status', 'changed', 'changed', to_jsonb(v_changed));
  end if;

  -- A plan already in the library (given to one more client) is given as it is now and never written over.
  if not exists (select 1 from public.meal_plans m where m.id = v_id and m.workspace_id = p_workspace) then
    perform public.save_meal_plan(p_plan);
  end if;
  perform public.assign_meal_plan(v_id, v_todo, p_starts_on, p_weeks);
  return '{"status": "assigned"}'::jsonb;
end;
$$;
comment on function public.assistant_assign_meal_plan(uuid, jsonb, jsonb, date, integer) is
  'Sova''s Confirm press: saves one draft meal plan and gives it to 1 to 20 clients for whole weeks, as the signed-in '
  'coach, all or nothing. {"status": "assigned"}, or "off" / "changed" with the clients, and nothing written.';

create function public.assistant_end_meal_plan(p_workspace uuid, p_client uuid, p_assignment uuid, p_last_day date)
returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_run public.client_meal_plans;
begin
  if p_workspace is null or public.my_assistant_workspace() is distinct from p_workspace then
    raise exception 'no_access' using errcode = '42501';
  end if;
  if p_client is null or p_assignment is null or p_last_day is null then
    raise exception 'A client, their plan and a last day are required' using errcode = '22004';
  end if;
  if cardinality(public.assistant_ids_off(p_workspace, array[p_client])) > 0 then
    return jsonb_build_object('status', 'off', 'off', jsonb_build_array(p_client));
  end if;
  select * into v_run from public.client_meal_plans a
  where a.id = p_assignment and a.workspace_id = p_workspace and a.client_id = p_client;
  if not found then
    raise exception 'That plan is not this client''s' using errcode = '42501';
  end if;
  -- Already over by then (a retry, or ended elsewhere): nothing to change, and never a later last day.
  if v_run.ends_on > p_last_day then
    perform public.end_meal_plan(p_assignment, p_last_day);
  end if;
  return '{"status": "ended"}'::jsonb;
end;
$$;
comment on function public.assistant_end_meal_plan(uuid, uuid, uuid, date) is
  'Sova''s Confirm press: ends one client''s meal plan on a day, as the signed-in coach. {"status": "ended"}, or '
  '{"status": "off"} with nothing written. The plan itself stays in the library.';

revoke execute on function public.assistant_meal_recipes(uuid) from public, anon, service_role;
revoke execute on function public.assistant_meal_foods(uuid, text[]) from public, anon, service_role;
revoke execute on function public.assistant_meal_clients(uuid, uuid[]) from public, anon, service_role;
revoke execute on function public.assistant_assign_meal_plan(uuid, jsonb, jsonb, date, integer) from public, anon, service_role;
revoke execute on function public.assistant_end_meal_plan(uuid, uuid, uuid, date) from public, anon, service_role;
grant execute on function public.assistant_meal_recipes(uuid) to authenticated;
grant execute on function public.assistant_meal_foods(uuid, text[]) to authenticated;
grant execute on function public.assistant_meal_clients(uuid, uuid[]) to authenticated;
grant execute on function public.assistant_assign_meal_plan(uuid, jsonb, jsonb, date, integer) to authenticated;
grant execute on function public.assistant_end_meal_plan(uuid, uuid, uuid, date) to authenticated;
