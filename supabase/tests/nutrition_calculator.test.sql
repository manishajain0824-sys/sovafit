begin;
select plan(58);

-- Fixtures (as postgres)
select tests.create_user('nc-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('nc-staff-a@t.local', 'Staff A') as staff_a \gset
select tests.create_user('nc-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('nc-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('nc-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('nc-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('NC Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('NC Workspace B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');

\set calc '{"method":"katch_mcardle","sex":"female","age":34,"height_cm":168,"weight_kg":72.4,"body_fat_pct":28.5,"activity":"moderate","activity_factor":1.55,"direction":"lose","rate_lb_week":1,"preset":"balanced","bmr":1488,"tdee":2306,"calories":1800,"protein_g":135,"carbs_g":180,"fat_g":60,"minimum_calories":1488}'
\set goal '{"calories":1850,"protein_g":130,"carbs_g":202,"fat_g":58}'

-- Structure
select ok((select bool_and(c.relrowsecurity) from pg_class c
  where c.oid in ('public.nutrition_calculations'::regclass, 'public.nutrition_goal_changes'::regclass)),
  'RLS is enabled on calculations and goal history');
select ok(not has_table_privilege('anon', 'public.nutrition_calculations', 'select')
  and not has_table_privilege('anon', 'public.nutrition_goal_changes', 'select'), 'anon has no access');
select ok(not has_table_privilege('authenticated', 'public.nutrition_calculations', 'update')
  and not has_table_privilege('authenticated', 'public.nutrition_calculations', 'delete'), 'nobody changes or deletes a calculation');
select ok(not has_table_privilege('authenticated', 'public.nutrition_goal_changes', 'insert')
  and not has_table_privilege('authenticated', 'public.nutrition_goal_changes', 'update')
  and not has_table_privilege('authenticated', 'public.nutrition_goal_changes', 'delete'), 'nobody writes history directly');

-- Coach A: a draft, then a sent calculation
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.save_nutrition_calculation(%L, %L, %L, %L, false)$$, :'ws_a', :'a1', :'calc', :'goal'),
  'the coach saves a draft');
select is((select count(*)::int from public.nutrition_targets where client_id = :'a1'), 0, 'a draft changes no goal');
select public.save_nutrition_calculation(:'ws_a', :'a1', :'calc'::jsonb, :'goal'::jsonb, true, 'Start here') as calc1 \gset
select is((select array[calories, protein_g, carbs_g, fat_g, min_calories] from public.nutrition_targets where client_id = :'a1'),
  array[1850, 130, 202, 58, 1488]::numeric[], 'Save & send sets the active goal and the floor');
select is((select array[created_by::text, method, calories::text, final_calories::text, sent::text]
  from public.nutrition_calculations where id = :'calc1'),
  array[:'coach_a', 'katch_mcardle', '1800', '1850', 'true'], 'the calculation keeps inputs, outputs, coach and what was sent');
select is((select array[kind, changed_by_role, calculation_id::text, new_calories::text, note]
  from public.nutrition_goal_changes where client_id = :'a1'),
  array['calculation', 'coach', :'calc1', '1850', 'Start here'], 'the change is in the history');
reset role;
select is((select count(*)::int from public.push_outbox where user_id = :'a1' and type = 'food_targets'), 1, 'the client gets a push');
select tests.act_as(:'coach_a');
select throws_ok(format($$update public.nutrition_calculations set calories = 1 where id = %L$$, :'calc1'), '42501', null,
  'a calculation cannot be changed');
select throws_ok(format($$delete from public.nutrition_calculations where id = %L$$, :'calc1'), '42501', null,
  'a calculation cannot be deleted');
select throws_ok(format($$select public.save_nutrition_calculation(%L, %L, %L, %L, true)$$, :'ws_b', :'b1', :'calc', :'goal'),
  '42501', null, 'coach A cannot save for workspace B');
select throws_ok(format($$select public.save_nutrition_calculation(%L, %L, %L, %L, true)$$, :'ws_a', :'b1', :'calc', :'goal'),
  '42501', null, 'coach A cannot save for B''s client in their own workspace');
select throws_ok(format($$select public.save_nutrition_calculation(%L, %L, %L, %L, true)$$, :'ws_a', :'a1',
  replace(:'calc', '"rate_lb_week":1', '"rate_lb_week":0.7'), :'goal'), '23514', null, 'the rate goes in 0.5 lb steps');

-- Below the minimum: a warning for the coach, so it saves; the floor follows the coach's number.
select lives_ok(format($$select public.save_nutrition_calculation(%L, %L, %L, %L, true)$$, :'ws_a', :'a2', :'calc',
  '{"calories":1300,"protein_g":120,"carbs_g":110,"fat_g":42}'), 'the coach may send below the minimum');
select is((select min_calories from public.nutrition_targets where client_id = :'a2'), 1300::numeric,
  'the floor is the coach''s own lower number');

-- Coach B sees nothing of workspace A
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.nutrition_calculations), 0, 'coach B reads no calculations of A');
select is((select count(*)::int from public.nutrition_goal_changes), 0, 'coach B reads no history of A');
select throws_ok(format($$insert into public.nutrition_calculations (workspace_id, client_id, method, sex, weight_kg,
  body_fat_pct, activity, activity_factor, direction, rate_lb_week, preset, bmr, tdee, calories, protein_g, carbs_g, fat_g,
  minimum_calories, final_calories, final_protein_g, final_carbs_g, final_fat_g)
  values (%L, %L, 'katch_mcardle', 'male', 80, 20, 'light', 1.375, 'maintain', 0, 'balanced', 1700, 2300, 2300, 170, 230, 77,
  1700, 2300, 170, 230, 77)$$, :'ws_a', :'a1'), '42501', null, 'coach B cannot add a calculation in A');

-- Client A1
select tests.act_as(:'a1');
select is((select count(*)::int from public.nutrition_goal_changes), 1, 'A1 reads their own history');
select is((select count(*)::int from public.nutrition_calculations), 1, 'A1 reads their own sent calculation, never the draft');
select is((select count(*)::int from public.nutrition_calculations where not sent), 0, 'a client sees no drafts');
select throws_ok(format($$insert into public.nutrition_calculations (workspace_id, client_id, method, sex, weight_kg,
  body_fat_pct, activity, activity_factor, direction, rate_lb_week, preset, bmr, tdee, calories, protein_g, carbs_g, fat_g,
  minimum_calories, final_calories, final_protein_g, final_carbs_g, final_fat_g)
  values (%L, %L, 'katch_mcardle', 'male', 80, 20, 'light', 1.375, 'maintain', 0, 'balanced', 1700, 2300, 2300, 170, 230, 77,
  1700, 2300, 170, 230, 77)$$, :'ws_a', :'a1'), '42501', null, 'a client cannot add a calculation');
select throws_ok(format($$select public.save_nutrition_calculation(%L, %L, %L, %L, true)$$, :'ws_a', :'a1', :'calc', :'goal'),
  '42501', null, 'a client cannot send a calculation');
update public.nutrition_targets set calories = 1000, min_calories = 0 where client_id = :'a1';
select is((select array[calories, min_calories] from public.nutrition_targets where client_id = :'a1'), array[1850, 1488]::numeric[],
  'a client cannot change their goal or floor directly');
select throws_ok(format($$insert into public.nutrition_targets (workspace_id, client_id, calories) values (%L, %L, 1000)
  on conflict (workspace_id, client_id) do update set min_calories = 0$$, :'ws_a', :'a1'), '42501', null,
  'a client cannot write their targets directly');
select throws_ok(format($$select public.set_my_nutrition_goal(%L, 1400, 130, 150, 50)$$, :'ws_a'), '23514', null,
  'a client cannot go below the coach''s floor');
select throws_ok(format($$select public.set_my_nutrition_goal(%L, 2000, 130, 235, 60)$$, :'ws_b'), '42501', null,
  'a client cannot set goals in another workspace');
select lives_ok(format($$select public.set_my_nutrition_goal(%L, 2000, 130, 235, 60, 'Too hungry on training days.')$$, :'ws_a'),
  'a client changes their own goal');
select is((select array[calories, carbs_g, fat_g, min_calories] from public.nutrition_targets where client_id = :'a1'),
  array[2000, 235, 60, 1488]::numeric[], 'the active goal is the client''s, the floor stays');
select is((select array[kind, changed_by_role, old_calories::text, new_calories::text, old_carbs_g::text, new_carbs_g::text, note]
  from public.nutrition_goal_changes where client_id = :'a1' and kind = 'client_edit'),
  array['client_edit', 'client', '1850', '2000', '202.0', '235.0', 'Too hungry on training days.'], 'old → new and the note are kept');
select is((select count(*)::int from public.nutrition_goal_changes where review is null and kind = 'client_edit'), 1, 'it waits for the coach');
select is((select count(*)::int from public.coach_notifications), 0, 'a client reads no bell lines');
select throws_ok(format($$select public.review_nutrition_goal_change(id, 'keep') from public.nutrition_goal_changes
  where kind = 'client_edit'$$), '42501', null, 'a client cannot answer their own change');
reset role;
select is((select count(*)::int from public.push_outbox where user_id = :'a1' and type = 'food_targets'), 1,
  'a client''s own change sends them no push');
select is((select count(*)::int from public.coach_notifications where client_id = :'a1' and kind = 'nutrition_goal_changed'), 2,
  'every coach of the workspace gets a bell line');
select id as edit1 from public.nutrition_goal_changes where client_id = :'a1' and kind = 'client_edit' \gset

-- A2 cannot see A1's history
select tests.act_as(:'a2');
select is((select count(*)::int from public.nutrition_goal_changes where client_id = :'a1'), 0, 'A2 cannot read A1''s history');
select is((select count(*)::int from public.nutrition_calculations where client_id = :'a1'), 0, 'A2 cannot read A1''s calculations');

-- Coach B cannot answer it
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.review_nutrition_goal_change(%L, 'keep')$$, :'edit1'), '42501', null,
  'coach B cannot answer A1''s change');
select is((select count(*)::int from public.coach_notifications where client_id = :'a1'), 0, 'coach B has no line about A1');

-- Coach A keeps it
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.coach_notifications where kind = 'nutrition_goal_changed' and read_at is null), 1,
  'coach A has one unread line');
select lives_ok(format($$select public.review_nutrition_goal_change(%L, 'keep')$$, :'edit1'), 'coach A keeps the change');
select is((select review from public.nutrition_goal_changes where id = :'edit1'), 'kept', 'the change is kept');
select is((select count(*)::int from public.coach_notifications where kind = 'nutrition_goal_changed' and read_at is null), 0,
  'the line is read');
select throws_ok(format($$select public.review_nutrition_goal_change(%L, 'restore')$$, :'edit1'), '55000', null,
  'an answered change cannot be answered again');

-- Another edit, then restore
select tests.act_as(:'a1');
select public.set_my_nutrition_goal(:'ws_a', 2200, 130, 285, 60, '');
reset role;
select id as edit2 from public.nutrition_goal_changes where client_id = :'a1' and kind = 'client_edit' and review is null \gset
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.review_nutrition_goal_change(%L, 'restore')$$, :'edit2'), 'coach A restores');
select is((select array[calories, protein_g, carbs_g, fat_g] from public.nutrition_targets where client_id = :'a1'),
  array[1850, 130, 202, 58]::numeric[], 'the coach''s numbers are back');
select is((select review from public.nutrition_goal_changes where id = :'edit2'), 'restored', 'the change is marked restored');
select is((select count(*)::int from public.nutrition_goal_changes where client_id = :'a1' and kind = 'restore'), 1,
  'the restore is a new history row');
reset role;
select is((select count(*)::int from public.push_outbox where user_id = :'a1' and type = 'food_targets'), 1,
  'the client hears about it (the pending push is updated)');

-- A coach edit on the Food tab is recorded too, and settles a waiting client edit
select tests.act_as(:'a1');
select public.set_my_nutrition_goal(:'ws_a', 1900, 130, 215, 58, '');
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.set_nutrition_targets(%L, %L, 1950, 140, 210, 60)$$, :'ws_a', :'a1'), 'the coach edits on the Food tab');
select is((select kind from public.nutrition_goal_changes where client_id = :'a1' order by created_at desc, (kind = 'coach_edit') desc limit 1),
  'coach_edit', 'the Food tab edit is in the history');
select is((select count(*)::int from public.nutrition_goal_changes where client_id = :'a1' and kind = 'client_edit' and review is null), 0,
  'the waiting client edit is replaced');

-- A client's own first edit made the goal: Restore has nothing to put back
select tests.act_as(:'b1');
select public.set_my_nutrition_goal(:'ws_b', 2100, 120, 250, 70, '');
reset role;
select id as edit_b from public.nutrition_goal_changes where client_id = :'b1' and kind = 'client_edit' \gset
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.review_nutrition_goal_change(%L, 'restore')$$, :'edit_b'), '55000', null,
  'restore refuses when there is no coach goal to put back');
select is((select array[calories, protein_g, carbs_g, fat_g] from public.nutrition_targets where client_id = :'b1'),
  array[2100, 120, 250, 70]::numeric[], 'the client''s goal is untouched');
select lives_ok(format($$select public.review_nutrition_goal_change(%L, 'keep')$$, :'edit_b'), 'coach B can still keep it');

-- A past client
select tests.act_as(:'coach_a');
select public.remove_client(:'ws_a', :'a2');
select tests.act_as(:'a2');
select throws_ok(format($$select public.set_my_nutrition_goal(%L, 2000, 130, 235, 60)$$, :'ws_a'), '42501', null,
  'a past client cannot change goals');

select * from finish();
rollback;
