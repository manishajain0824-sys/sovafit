begin;
select plan(57);

-- Pinned forms on Home (migration 20261128000400_form_pins.sql): each coach user's own pins, inside a workspace he
-- coaches. Owner and staff never see each other's; other workspaces, clients and anon see and change nothing.

-- Fixtures (as postgres): workspace A (owner Nora, staff Sam, client Ivy); workspace B (owner Rafe); Dana is staff in both.
select tests.create_user('fp-owner-a@t.local', 'Nora Vale') as owner_a \gset
select tests.create_user('fp-staff-a@t.local', 'Sam Staff') as staff_a \gset
select tests.create_user('fp-ivy@t.local', 'Ivy Marsh') as ivy \gset
select tests.create_user('fp-owner-b@t.local', 'Rafe Doran') as owner_b \gset
select tests.create_user('fp-dana@t.local', 'Dana Both') as dana \gset
select tests.create_workspace('FP Workspace A', :'owner_a') as ws_a \gset
select tests.create_workspace('FP Workspace B', :'owner_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
-- Dana coaches both workspaces (staff in each).
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'dana', 'staff'), (:'ws_b', :'dana', 'staff');
select tests.add_client(:'ws_a', :'ivy');
-- Each workspace has its seeded "Initial client interview"; add one more to A.
select id as tpl_a from public.form_templates where workspace_id = :'ws_a' and ready_made \gset
select id as tpl_b from public.form_templates where workspace_id = :'ws_b' and ready_made \gset
insert into public.form_templates (workspace_id, name, doc) values (:'ws_a', 'Intake',
  '{"v":1,"sections":[{"id":"s1","title":"S","questions":[{"id":"q1","title":"Q","type":"text","required":false}]}]}')
returning id as tpl_a2 \gset

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

select ok((select relrowsecurity from pg_class where oid = 'public.form_pins'::regclass), 'form_pins has RLS on');
select table_privs_are('public', 'form_pins', 'anon', array[]::text[], 'anon has no rights on form_pins');
select table_privs_are('public', 'form_pins', 'service_role', array['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
  'service_role has exactly select/insert/update/delete on form_pins');
select ok(not has_column_privilege('authenticated', 'public.form_pins', 'coach_id', 'insert'), 'nobody sets coach_id on insert');
select ok(not has_column_privilege('authenticated', 'public.form_pins', 'workspace_id', 'update')
  and not has_column_privilege('authenticated', 'public.form_pins', 'template_id', 'update')
  and not has_column_privilege('authenticated', 'public.form_pins', 'coach_id', 'update'),
  'only position can be updated');

-- ---------- The owner pins two forms ----------
select tests.act_as(:'owner_a');
select lives_ok(format($$insert into public.form_pins (workspace_id, template_id, position) values (%L, %L, 0), (%L, %L, 1)$$,
  :'ws_a', :'tpl_a', :'ws_a', :'tpl_a2'), 'the owner pins two of his workspace''s forms');
select results_eq('select template_id from public.form_pins order by position', format('values (%L::uuid), (%L::uuid)', :'tpl_a', :'tpl_a2'),
  'he reads them back in his order');
select is((select count(*)::int from public.form_pins where coach_id = :'owner_a'), 2, 'they are his (coach_id defaults to him)');
select throws_ok(format($$insert into public.form_pins (workspace_id, template_id) values (%L, %L)$$, :'ws_a', :'tpl_a'), '23505', null,
  'the same form can''t be pinned twice');
select lives_ok(format($$update public.form_pins set position = 5 where template_id = %L$$, :'tpl_a'), 'he reorders (position)');
select throws_ok(format($$update public.form_pins set template_id = %L where template_id = %L$$, :'tpl_a2', :'tpl_a'), '42501', null,
  'he can''t point a pin at another template');
select throws_ok(format($$update public.form_pins set workspace_id = %L$$, :'ws_b'), '42501', null,
  'or move it to another workspace');
select throws_ok(format($$insert into public.form_pins (coach_id, workspace_id, template_id) values (%L, %L, %L)$$, :'staff_a', :'ws_a', :'tpl_a2'), '42501', null,
  'he can''t pin for someone else (coach_id)');

-- ---------- Cross-workspace ----------
select throws_ok(format($$insert into public.form_pins (workspace_id, template_id) values (%L, %L)$$, :'ws_a', :'tpl_b'), '42501', null,
  'another workspace''s form can''t be pinned under his workspace');
select throws_ok(format($$insert into public.form_pins (workspace_id, template_id) values (%L, %L)$$, :'ws_b', :'tpl_b'), '42501', null,
  'nor in a workspace he doesn''t coach');

select tests.act_as(:'owner_b');
select is((select count(*)::int from public.form_pins), 0, 'another workspace''s coach sees none of his pins');
select lives_ok(format($$update public.form_pins set position = 9 where coach_id = %L$$, :'owner_a'), 'another workspace''s coach: update runs');
select lives_ok(format($$delete from public.form_pins where coach_id = %L$$, :'owner_a'), 'and delete runs');
select lives_ok(format($$select public.set_form_pin_order(%L, array[%L, %L]::uuid[])$$, :'ws_a', :'tpl_a2', :'tpl_a'), 'and the reorder call runs');
select throws_ok(format($$select public.pin_form(%L, %L)$$, :'ws_a', :'tpl_a'), '42501', null, 'but pin_form in a workspace he doesn''t coach is refused');
select pg_temp.as_owner();
select results_eq(format('select template_id, position from public.form_pins where coach_id = %L order by position', :'owner_a'),
  format('values (%L::uuid, 1), (%L::uuid, 5)', :'tpl_a2', :'tpl_a'),
  'none of it changed or deleted the owner''s pins');

-- ---------- The template must be in the pin's workspace, even for a coach of both ----------
select tests.act_as(:'dana');
select throws_ok(format($$insert into public.form_pins (workspace_id, template_id) values (%L, %L)$$, :'ws_a', :'tpl_b'), '42501', null,
  'a coach of A and B can''t file B''s form under A');
select throws_ok(format($$select public.pin_form(%L, %L)$$, :'ws_a', :'tpl_b'), '42501', null, 'not through pin_form either');
select lives_ok(format($$insert into public.form_pins (workspace_id, template_id) values (%L, %L)$$, :'ws_b', :'tpl_b'),
  'but pins it under B');
select lives_ok(format($$select public.pin_form(%L, %L)$$, :'ws_a', :'tpl_a'), 'and pins A''s form under A');
select is((select count(*)::int from public.form_pins), 2, 'she sees both of hers');

-- ---------- Cross-coach: staff of the same workspace ----------
select tests.act_as(:'staff_a');
select is((select count(*)::int from public.form_pins), 0, 'the staff coach doesn''t see the owner''s pins');
select lives_ok(format($$insert into public.form_pins (workspace_id, template_id) values (%L, %L)$$, :'ws_a', :'tpl_a2'),
  'and pins his own (the same form is fine)');
select is((select count(*)::int from public.form_pins), 1, 'he sees only his own');
select lives_ok(format($$update public.form_pins set position = 9 where coach_id = %L$$, :'owner_a'), 'staff: update of the owner''s pins runs');
select lives_ok(format($$delete from public.form_pins where coach_id = %L$$, :'owner_a'), 'and delete runs');
select tests.act_as(:'owner_a');
select is((select count(*)::int from public.form_pins), 2, 'the owner still has both: staff couldn''t delete them');
select is((select count(*)::int from public.form_pins where position = 9), 0, 'nor reorder them');
select is((select count(*)::int from public.form_pins where coach_id = :'staff_a'), 0, 'and the owner doesn''t see the staff coach''s pin');

-- ---------- Clients and anon ----------
select tests.act_as(:'ivy');
select is((select count(*)::int from public.form_pins), 0, 'a client sees no pins');
select throws_ok(format($$insert into public.form_pins (workspace_id, template_id) values (%L, %L)$$, :'ws_a', :'tpl_a'), '42501', null,
  'a client can''t pin');
select lives_ok('delete from public.form_pins', 'a client''s delete runs');
select tests.act_as_anon();
select throws_ok('select count(*) from public.form_pins', '42501', null, 'anon can''t read form_pins');
select pg_temp.as_owner();
select is((select count(*)::int from public.form_pins), 5, 'the client''s delete removed nothing');

-- ---------- Order: set_form_pin_order and pin_form ----------
select tests.act_as(:'owner_a');
insert into public.form_templates (workspace_id, name, doc) values (:'ws_a', 'Check-in',
  '{"v":1,"sections":[{"id":"s1","title":"S","questions":[{"id":"q1","title":"Q","type":"text","required":false}]}]}')
returning id as tpl_a3 \gset
select lives_ok(format($$select public.pin_form(%L, %L)$$, :'ws_a', :'tpl_a3'), 'pin_form pins at the end');
select lives_ok(format($$select public.pin_form(%L, %L, 0)$$, :'ws_a', :'tpl_a2'), 'and pins again at the top (Undo of an unpin)');
select results_eq('select template_id, position from public.form_pins order by position',
  format('values (%L::uuid, 0), (%L::uuid, 1), (%L::uuid, 2)', :'tpl_a2', :'tpl_a', :'tpl_a3'),
  'positions are 0, 1, 2 in the new order');
select lives_ok(format($$select public.set_form_pin_order(%L, array[%L, %L]::uuid[])$$, :'ws_a', :'tpl_a3', :'tpl_b'),
  'a reorder naming one of his pins and someone else''s form');
select results_eq('select template_id, position from public.form_pins order by position',
  format('values (%L::uuid, 0), (%L::uuid, 1), (%L::uuid, 2)', :'tpl_a3', :'tpl_a2', :'tpl_a'),
  'moves his named pin first, keeps the rest in order, and pins nothing new');
select pg_temp.as_owner();
select is((select count(*)::int from public.form_pins where coach_id = :'staff_a'), 1, 'the staff coach''s pin is untouched by the owner''s reorder');

-- ---------- A deleted form drops off every pin list ----------
select tests.act_as(:'owner_a');
delete from public.form_templates where id = :'tpl_a2';
select pg_temp.as_owner();
select is((select count(*)::int from public.form_pins where template_id = :'tpl_a2'), 0, 'deleting a form removes its pins (owner''s and staff''s)');

-- ---------- Leaving the workspace ----------
select tests.act_as(:'staff_a');
select lives_ok(format($$select public.pin_form(%L, %L)$$, :'ws_a', :'tpl_a'), 'the staff coach pins another form');
select pg_temp.as_owner();
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'staff_a';
select is((select count(*)::int from public.form_pins where coach_id = :'staff_a'), 0, 'removing him from the workspace deletes his pins there');
-- Even a pin left behind (written as the owner) stays out of his reach.
insert into public.form_pins (coach_id, workspace_id, template_id, position) values (:'staff_a', :'ws_a', :'tpl_a', 0);
select tests.act_as(:'staff_a');
select is((select count(*)::int from public.form_pins), 0, 'a staff coach removed from the workspace sees no pins there');
select lives_ok('update public.form_pins set position = 7', 'his update runs');
select lives_ok('delete from public.form_pins', 'and his delete runs');
select throws_ok(format($$insert into public.form_pins (workspace_id, template_id) values (%L, %L)$$, :'ws_a', :'tpl_a3'), '42501', null,
  'but he can''t pin there');
select pg_temp.as_owner();
select results_eq(format('select position from public.form_pins where coach_id = %L', :'staff_a'), 'values (0)',
  'and neither changed nor deleted the leftover pin');

-- No longer a coach in B (now a client there): Dana's pins in B go, hers in A stay.
update public.workspace_members set role = 'client' where workspace_id = :'ws_b' and user_id = :'dana';
select is((select count(*)::int from public.form_pins where coach_id = :'dana' and workspace_id = :'ws_b'), 0, 'a coach who becomes a client loses her pins there');
select is((select count(*)::int from public.form_pins where coach_id = :'dana' and workspace_id = :'ws_a'), 1, 'and keeps them where she still coaches');

-- ---------- Functions ----------
select ok(not has_function_privilege('anon', 'public.pin_form(uuid, uuid, integer)', 'execute')
  and not has_function_privilege('anon', 'public.set_form_pin_order(uuid, uuid[])', 'execute'), 'anon can''t call the pin functions');
select is((select bool_and(not prosecdef) from pg_proc where proname in ('pin_form', 'set_form_pin_order') and pronamespace = 'public'::regnamespace),
  true, 'the pin functions run as the caller (RLS applies)');

select * from finish();
rollback;
