begin;
select plan(35);

-- Showing a one-client metric for all clients, and a client reading their Metrics layout
-- (20261202130200_metric_layouts_for_all.sql).

select tests.create_user('mlfa-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('mlfa-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('mlfa-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('mlfa-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('mlfa-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('mlfa-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('MLFA Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('MLFA Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');

-- Coach-made one-client metrics for a1.
insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
values (:'ws_a', :'a1', 'Biceps A1', 'length', 'cm', 1, 100) returning id as a1_coach \gset
insert into public.custom_metrics (workspace_id, client_id, name, min, max)
values (:'ws_a', :'a1', 'Neck A1', 1, 100) returning id as a1_coach2 \gset
insert into public.custom_metrics (workspace_id, client_id, name, min, max)
values (:'ws_a', :'a1', 'Hip', 1, 300) returning id as hip_a1 \gset
insert into public.custom_metrics (workspace_id, client_id, name, min, max)
values (:'ws_a', :'a1', 'Thigh A1', 1, 300) returning id as full_case \gset
insert into public.custom_metrics (workspace_id, client_id, name, min, max, archived_at)
values (:'ws_a', :'a1', 'Old A1', 1, 300, now()) returning id as archived_m \gset
insert into public.custom_metrics (workspace_id, name, min, max)
values (:'ws_b', 'B m', 1, 100);

-- Client-made metrics: a1's "Hips" and a2's own "Hip".
select tests.act_as(:'a1');
insert into public.custom_metrics (workspace_id, client_id, name, kind, unit_label, min, max)
values (:'ws_a', :'a1', 'Hips', 'length', 'cm', 1, 300) returning id as a1_own \gset
reset role;
select tests.act_as(:'a2');
insert into public.custom_metrics (workspace_id, client_id, name, min, max)
values (:'ws_a', :'a2', 'Hip', 1, 300);
reset role;

-- Layouts: no default yet; a1 has their own (with Biceps A1 hidden); ws_b has a default.
insert into public.metric_layouts (workspace_id, client_id, tile_order, hidden)
values (:'ws_a', :'a1', array['waist_cm', 'weight_kg'], array['custom:' || :'a1_coach', 'vo2_max']);
insert into public.metric_layouts (workspace_id, client_id, tile_order)
values (:'ws_b', null, array['weight_kg']);

-- ---------- Grants ----------
select ok(not has_function_privilege('anon', 'public.show_custom_metric_for_all(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.show_custom_metric_for_all(uuid)', 'execute'),
  'only signed-in users may call show_custom_metric_for_all');
select ok(not has_function_privilege('anon', 'public.my_metric_layout(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.my_metric_layout(uuid)', 'execute'),
  'anon cannot read layouts');
select ok(not has_function_privilege('authenticated', 'private.append_metric_to_layouts(uuid, text, boolean)', 'execute')
  and not has_function_privilege('anon', 'private.append_metric_to_layouts(uuid, text, boolean)', 'execute')
  and not has_function_privilege('service_role', 'private.append_metric_to_layouts(uuid, text, boolean)', 'execute'),
  'nobody calls the private append helper directly');

-- ---------- The coach widens a metric ----------
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'a1_coach'), 'the coach widens his one-client metric');
select is((select client_id from public.custom_metrics where id = :'a1_coach'), null::uuid, 'now for all clients');
select ok((select bool_and(('custom:' || :'a1_coach') = any(tile_order)) from public.metric_layouts where workspace_id = :'ws_a'),
  'appended to the default and every client layout');
select is((select tile_order[1:6] from public.metric_layouts where workspace_id = :'ws_a' and client_id is null),
  array['weight_kg','body_fat_pct','smm_kg','vo2_max','waist_cm','resting_hr_bpm'], 'a new default keeps the six first');
select is((select tile_order from public.metric_layouts where workspace_id = :'ws_a' and client_id is null),
  array['weight_kg','body_fat_pct','smm_kg','vo2_max','waist_cm','resting_hr_bpm', 'custom:' || :'a1_coach'],
  'the new default ends with the widened metric');
select is((select hidden from public.metric_layouts where workspace_id = :'ws_a' and client_id = :'a1'),
  array['vo2_max'], 'a layout that hid the metric shows it now (other hidden tiles stay hidden)');
select is((select tile_order from public.metric_layouts where workspace_id = :'ws_a' and client_id = :'a1'),
  array['waist_cm', 'weight_kg', 'custom:' || :'a1_coach'], 'a client layout keeps its order and gets the metric last');
select lives_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'a1_coach'), 'widening again is fine');
select is((select count(*)::int from public.metric_layouts l, unnest(l.tile_order) k
  where l.workspace_id = :'ws_a' and k = 'custom:' || :'a1_coach'),
  (select count(*)::int from public.metric_layouts where workspace_id = :'ws_a'), 'and does not add the key twice');
reset role;
update public.metric_layouts set hidden = hidden || ('custom:' || :'a1_coach') where workspace_id = :'ws_a' and client_id = :'a1';
select tests.act_as(:'coach_a');
select lives_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'a1_coach'), 'calling again after the coach hid it');
select ok((select ('custom:' || :'a1_coach') = any(hidden) from public.metric_layouts
  where workspace_id = :'ws_a' and client_id = :'a1'), 'leaves the tile the coach hid hidden');
reset role;
update public.metric_layouts set hidden = array['vo2_max'] where workspace_id = :'ws_a' and client_id = :'a1';
select tests.act_as(:'coach_a');
insert into public.custom_metrics (workspace_id, name, min, max)
values (:'ws_a', 'Chest', 1, 300) returning id as chest \gset
select lives_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'chest'),
  'a metric just added for all clients is put on the layouts');
select ok((select bool_and(('custom:' || :'chest') = any(tile_order)) from public.metric_layouts where workspace_id = :'ws_a')
  and (select count(*) from public.metric_layouts where workspace_id = :'ws_a') = 2,
  'appended to the default and every client layout');
select throws_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'a1_own'), '42501', null,
  'a client-made metric cannot be widened');
select throws_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'archived_m'), '23514', null,
  'an archived metric cannot be widened');
select throws_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'hip_a1'), '23505', null, 'widening checks names');
select isnt((select client_id from public.custom_metrics where id = :'hip_a1'), null::uuid, 'and "Hip" stays one-client');
reset role;
-- a3's own layout is full (100 keys).
insert into public.metric_layouts (workspace_id, client_id, tile_order)
values (:'ws_a', :'a3', array['weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'waist_cm', 'resting_hr_bpm']
  || array(select 'custom:' || gen_random_uuid() from generate_series(1, 94)));
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'full_case'), '23514',
  'A client''s Metrics layout is full (100 tiles).',
  'a full layout fails cleanly');
select isnt((select client_id from public.custom_metrics where id = :'full_case'), null::uuid, 'and the metric stays one-client');
select ok(not exists (select 1 from public.metric_layouts l
  where l.workspace_id = :'ws_a' and ('custom:' || :'full_case') = any(l.tile_order)), 'and no layout got its key');
select throws_ok(format($$select public.show_custom_metric_for_all(%L)$$, gen_random_uuid()), '42501', null,
  'an unknown metric is refused like any other');
reset role;
select is((select tile_order from public.metric_layouts where workspace_id = :'ws_b'), array['weight_kg'],
  'another workspace''s layouts are untouched');

-- ---------- Others cannot widen ----------
select tests.act_as(:'a1');
select throws_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'a1_coach2'), '42501', null, 'a client cannot widen');
reset role;
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.show_custom_metric_for_all(%L)$$, :'a1_coach2'), '42501', null, 'coach_b cannot widen ws_a metrics');
reset role;
select is((select client_id from public.custom_metrics where id = :'a1_coach2'), :'a1'::uuid, 'Neck A1 stays one-client');

-- ---------- my_metric_layout ----------
select tests.act_as(:'a1');
select is(public.my_metric_layout(:'ws_a') -> 'order', to_jsonb(array['waist_cm', 'weight_kg', 'custom:' || :'a1_coach', 'custom:' || :'chest']),
  'a client reads their own layout');
select is(public.my_metric_layout(:'ws_a') -> 'hidden', '["vo2_max"]'::jsonb, 'with their hidden tiles');
select is(public.my_metric_layout(:'ws_b'), null::jsonb, 'a client reads nothing of another workspace');
reset role;
select tests.act_as(:'a2');
select is(public.my_metric_layout(:'ws_a') -> 'order',
  to_jsonb(array['weight_kg','body_fat_pct','smm_kg','vo2_max','waist_cm','resting_hr_bpm', 'custom:' || :'a1_coach',
    'custom:' || :'chest']),
  'a client without one reads the default (never another client''s layout)');
reset role;
select tests.act_as(:'b1');
select is(public.my_metric_layout(:'ws_a'), null::jsonb, 'another workspace''s client reads nothing');
reset role;
select tests.act_as(:'coach_a');
select is(public.my_metric_layout(:'ws_a'), null::jsonb, 'a coach is not a client, so reads nothing here');
reset role;
-- No default and no own row: null.
delete from public.metric_layouts where workspace_id = :'ws_a' and client_id is null;
select tests.act_as(:'a2');
select is(public.my_metric_layout(:'ws_a'), null::jsonb, 'with no layout at all a client reads null');
reset role;

select * from finish();
rollback;
