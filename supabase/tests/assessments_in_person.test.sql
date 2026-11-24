begin;
select plan(77);

-- In-person assessments (migration 20261124200000_assessments_in_person.sql): an Initial run for someone not in the app
-- yet is the coach's only while unlinked; Add to client links it to a current client of the same workspace only; a
-- client who already has an Initial keeps theirs and the in-person one goes under Past cycles; the Undo; the invite.

select tests.create_user('ip-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('ip-a1@t.local', 'Vera Kim') as a1 \gset
select tests.create_user('ip-a2@t.local', 'Dani Price') as a2 \gset
select tests.create_user('ip-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('ip-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('IP Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('IP Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_b', :'b1');

create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- Runs one whole in-person Initial as the signed-in coach and returns its id.
create function pg_temp.run_in_person(ws uuid, name text) returns uuid language plpgsql as $$
declare
  v_id uuid;
  v_test uuid;
begin
  v_id := public.start_in_person_assessment(ws, name, current_date, 'normal', 'flat', '', array['overhead_squat']);
  select id into v_test from public.assessment_tests where assessment_id = v_id;
  perform public.save_assessment_test(v_test, 'done', '[{"checkpoint_id":"ohs.knee_valgus","side":"L","severity":"severe"}]',
    '[]', '{}', false, false, '', '', 50::smallint);
  perform public.finish_assessment(v_id, jsonb_build_array(jsonb_build_object('test_id', v_test, 'score', 50)), 50::smallint);
  return v_id;
end;
$$;

-- ---------- Structure ----------
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and p.proname in ('start_in_person_assessment', 'attach_in_person_assessment', 'detach_in_person_assessment',
      'assessment_attaching', 'client_flags_before_update', 'client_flags_before_insert', 'assessments_before_write',
      'assessment_cycles_before_insert', 'assessment_cycles_before_delete')),
  'the new public functions run as the caller');
select ok((select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private' and p.proname = 'assessments_attach_invited')
  and not has_function_privilege('authenticated', 'private.assessments_attach_invited()', 'execute'),
  'the invite trigger is a private definer function nobody can call');
select ok(not has_function_privilege('anon', 'public.start_in_person_assessment(uuid, text, date, text, text, text, text[])', 'execute')
  and not has_function_privilege('anon', 'public.attach_in_person_assessment(uuid, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.detach_in_person_assessment(uuid)', 'execute'),
  'anon can call none of them');
select ok(exists (select 1 from pg_policy where polrelid = 'public.assessments'::regclass and polname = 'coach_two_step' and not polpermissive)
  and exists (select 1 from pg_policy where polrelid = 'public.assessment_cycles'::regclass and polname = 'coach_two_step' and not polpermissive)
  and exists (select 1 from pg_policy where polrelid = 'public.client_flags'::regclass and polname = 'coach_two_step' and not polpermissive),
  'the changed tables keep the restrictive two-step policy');

-- ---------- Run one before she joins ----------
select tests.act_as(:'coach_a');
select pg_temp.run_in_person(:'ws_a', 'Vera Kim') as ip1 \gset
select results_eq(format($$select client_id, cycle_id, slot, status, in_person, person_name from public.assessments where id = %L$$, :'ip1'),
  $$values (null::uuid, null::uuid, 'initial'::text, 'done'::text, true, 'Vera Kim'::text)$$,
  'it is saved under her name, unlinked, as a finished Initial');
select is((select score from public.assessments where id = :'ip1'), 50::smallint, 'with its score');
-- Findings and a body-map flag while it is a draft (a second one, still running).
select public.start_in_person_assessment(:'ws_a', 'Vera Kim', current_date, null, null, '', array['push_up']) as ip_draft \gset
select lives_ok(format($$select public.save_assessment_review(%L, '[{"muscle_id":"glute_max","side":"L","status":"under","review":"confirmed","sources":[]}]', '[]')$$, :'ip_draft'),
  'findings save for an unlinked draft');
select lives_ok(format($$insert into public.client_flags (workspace_id, client_id, assessment_id, region, side, type, note)
  values (%L, null, %L, 'knee', 'L', 'limitation', 'Old ACL repair')$$, :'ws_a', :'ip1'),
  'a body-map flag hangs off the unlinked assessment');
select throws_ok(format($$insert into public.client_flags (workspace_id, client_id, region, side, type) values (%L, null, 'knee', 'L', 'pain')$$, :'ws_a'),
  '42501', null, 'a flag needs a client or an assessment');
select throws_ok(format($$select public.start_in_person_assessment(%L, '  ', current_date, null, null, '', array['push_up'])$$, :'ws_a'),
  '22023', null, 'a name is needed');
select throws_ok(format($$insert into public.assessments (workspace_id, slot, person_name, assessed_on) values (%L, 'retest_1', 'X', current_date)$$, :'ws_a'),
  '23514', null, 'only an Initial can be run before someone is a client');

-- ---------- Unlinked = coach-only ----------
select tests.act_as(:'a1');
select is((select count(*)::int from public.assessments where id = :'ip1'), 0, 'the person (even once a client) can''t read it');
select is((select count(*)::int from public.client_flags where assessment_id = :'ip1'), 0, 'nor its flags');
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.assessments where id = :'ip1'), 0, 'another workspace''s coach can''t read it');
select is((select count(*)::int from public.assessment_tests where assessment_id = :'ip1'), 0, 'nor its tests');
select is((select count(*)::int from public.client_flags where assessment_id = :'ip1'), 0, 'nor its flags');
select throws_ok(format($$select public.start_in_person_assessment(%L, 'Sneaky', current_date, null, null, '', array['push_up'])$$, :'ws_a'),
  '42501', null, 'nobody runs one in another workspace');
select throws_ok(format($$insert into public.client_flags (workspace_id, client_id, assessment_id, region, side, type) values (%L, null, %L, 'knee', 'L', 'pain')$$, :'ws_a', :'ip1'),
  '42501', null, 'nobody adds a flag to another workspace''s assessment');
delete from public.assessments where id = :'ip1';
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.assessments where id = :'ip1'), 1, 'coach B can''t delete it');

-- ---------- Attach is same-workspace only ----------
select tests.act_as(:'coach_b');
select throws_ok(format($$select public.attach_in_person_assessment(%L, %L)$$, :'ip1', :'b1'), '42501', null,
  'coach B can''t attach coach A''s assessment, even to their own client');
select tests.act_as(:'coach_a');
select throws_ok(format($$select public.attach_in_person_assessment(%L, %L)$$, :'ip1', :'b1'), '42501', null,
  'coach A can''t attach it to another workspace''s client');
select throws_ok(format($$select public.attach_in_person_assessment(%L, %L)$$, :'ip_draft', :'a1'), '23514', null,
  'an assessment still in progress is finished first');
select throws_ok(format($$update public.assessments set client_id = %L where id = %L$$, :'a1', :'ip1'), '42501', null,
  'a straight update can''t link it');
select throws_ok(format($$update public.client_flags set client_id = %L where assessment_id = %L$$, :'a2', :'ip1'), '42501', null,
  'nor move its flags');

-- ---------- No Initial yet: it becomes her Initial ----------
select is(public.attach_in_person_assessment(:'ip1', :'a1'), 'initial', 'Add to client: Vera has no Initial, so it is hers');
select results_eq(format($$select a.client_id, c.number, a.slot, a.in_person, a.attached_at is not null
    from public.assessments a join public.assessment_cycles c on c.id = a.cycle_id where a.id = %L$$, :'ip1'),
  format($$values (%L::uuid, 1, 'initial'::text, true, true)$$, :'a1'), 'cycle 1''s Initial, marked in person');
select is((select client_id from public.client_flags where assessment_id = :'ip1'), :'a1'::uuid, 'its flags fill her Limitations & injuries');
select throws_ok(format($$update public.assessments set note = 'x' where id = %L$$, :'ip1'), '23514', null, 'it stays locked');
-- Retests continue as normal.
select lives_ok(format($$select public.start_assessment(%L, %L, 'retest_1', false, current_date, null, null, '', array['overhead_squat'])$$, :'ws_a', :'a1'),
  'Retest 1 starts on her page as usual');
select throws_ok(format($$select public.attach_in_person_assessment(%L, %L)$$, :'ip1', :'a2'), '42501', null,
  'a linked one can''t be attached again');

-- ---------- Undo ----------
select pg_temp.run_in_person(:'ws_a', 'Dani Price') as ip2 \gset
select is(public.attach_in_person_assessment(:'ip2', :'a2'), 'initial', 'Dani''s is added');
select is(public.detach_in_person_assessment(:'ip2'), true, 'Undo puts it back');
select results_eq(format($$select client_id, cycle_id, person_name from public.assessments where id = %L$$, :'ip2'),
  $$values (null::uuid, null::uuid, 'Dani Price'::text)$$, 'back in In person under her name');
select is((select count(*)::int from public.assessment_cycles where client_id = :'a2'), 0, 'the cycle made for it is gone');
select is(public.detach_in_person_assessment(:'ip1'), false, 'no Undo once something else is in the cycle');

-- ---------- Already has an Initial: filed under Past cycles ----------
select pg_temp.run_in_person(:'ws_a', 'Vera Kim') as ip3 \gset
select is(public.attach_in_person_assessment(:'ip3', :'a1'), 'past', 'Vera already has an Initial');
select results_eq(format($$select c.number, a.slot from public.assessments a join public.assessment_cycles c on c.id = a.cycle_id where a.id = %L$$, :'ip3'),
  $$values (0, 'initial'::text)$$, 'it is filed in its own cycle below the others');
select is((select a.id from public.assessments a join public.assessment_cycles c on c.id = a.cycle_id
    where a.client_id = :'a1' and a.slot = 'initial' order by c.number desc limit 1), :'ip1'::uuid, 'her own Initial stays the current one');
select throws_ok(format($$select public.start_assessment(%L, %L, 'retest_2', false, current_date, null, null, '', array['push_up'])$$, :'ws_a', :'a1'),
  '23514', null, 'the current cycle still runs in order');
select throws_ok(format($$insert into public.assessment_cycles (workspace_id, client_id, number) values (%L, %L, -5)$$, :'ws_a', :'a1'),
  '23514', null, 'a coach can''t make a past cycle by hand');

-- ---------- Review fixes ----------
-- A client's own flag can't point at someone else's in-person assessment (deleting that one would take it along).
select pg_temp.run_in_person(:'ws_a', 'Someone Else') as ip_other \gset
select throws_ok(format($$insert into public.client_flags (workspace_id, client_id, assessment_id, region, side, type) values (%L, %L, %L, 'knee', 'L', 'pain')$$, :'ws_a', :'a1', :'ip_other'),
  '42501', null, 'a client''s flag names no assessment');
-- Deleting a cycle takes the per-client lock first and leaves one that has an assessment.
select ok((select position('pg_advisory_xact_lock' in prosrc) > 0 from pg_proc where proname = 'assessment_cycles_before_delete'),
  'the cycle delete takes the per-client lock');
delete from public.assessment_cycles where client_id = :'a1' and number = 1;
select is((select count(*)::int from public.assessment_cycles where client_id = :'a1' and number = 1), 1, 'a cycle with assessments stays');
-- A flag added for an in-person assessment that was linked meanwhile goes to that client.
select lives_ok(format($$insert into public.client_flags (workspace_id, client_id, assessment_id, region, side, type, note) values (%L, null, %L, 'hip', 'R', 'pain', 'Late flag')$$, :'ws_a', :'ip1'),
  'a late flag for a linked in-person assessment is kept');
select is((select client_id from public.client_flags where note = 'Late flag'), :'a1'::uuid, 'and goes to the client it now belongs to');
-- A client's own assessment never takes a person's name.
select throws_ok(format($$update public.assessments set person_name = 'Someone' where client_id = %L and slot = 'retest_1'$$, :'a1'),
  '42501', null, 'a client''s draft can''t be given a name');

-- Undo twice, leaving only a filed cycle: a new Initial still opens cycle 1.
select pg_temp.as_owner();
select tests.create_user('ip-a3@t.local', 'Ivo Lund') as a3 \gset
select tests.add_client(:'ws_a', :'a3');
select tests.act_as(:'coach_a');
select pg_temp.run_in_person(:'ws_a', 'Ivo Lund') as u1 \gset
select pg_temp.run_in_person(:'ws_a', 'Ivo Lund') as u2 \gset
select public.attach_in_person_assessment(:'u1', :'a3');
select is(public.attach_in_person_assessment(:'u2', :'a3'), 'past', 'the second goes under Past cycles');
select ok(public.detach_in_person_assessment(:'u1'), 'Undo the Initial');
select lives_ok(format($$select public.start_assessment(%L, %L, 'initial', true, current_date, null, null, '', array['push_up'])$$, :'ws_a', :'a3'),
  'with only a filed cycle left, a new Initial still starts');
select is((select max(number) from public.assessment_cycles where client_id = :'a3'), 1, 'in cycle 1');

-- ---------- Second review (data safety) ----------
-- A flag can only hang off an in-person assessment: one pointing at a client's own assessment would go when that
-- draft is cancelled.
select id as a1_retest from public.assessments where client_id = :'a1' and slot = 'retest_1' \gset
select throws_ok(format($$insert into public.client_flags (workspace_id, client_id, assessment_id, region, side, type) values (%L, %L, %L, 'knee', 'L', 'pain')$$, :'ws_a', :'a1', :'a1_retest'),
  '42501', null, 'a flag can''t point at a client''s own assessment');
select throws_ok(format($$insert into public.client_flags (workspace_id, client_id, assessment_id, region, side, type) values (%L, null, %L, 'knee', 'L', 'pain')$$, :'ws_a', :'a1_retest'),
  '42501', null, 'nor through the late-flag path (client filled in from the assessment)');

-- Attach: only a current client of the workspace.
select pg_temp.as_owner();
select tests.create_user('ip-a4@t.local', 'Noor Hale') as a4 \gset
select tests.create_user('ip-stranger@t.local', 'Not A Client') as stranger \gset
select tests.create_user('ip-a5@t.local', 'Remi Tate') as a5 \gset
select tests.create_user('ip-a6@t.local', 'Lia Moss') as a6 \gset
select tests.add_client(:'ws_a', :'a4');
select tests.add_client(:'ws_a', :'a5');
select tests.add_client(:'ws_a', :'a6');
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a6';
select tests.act_as(:'coach_a');
select pg_temp.run_in_person(:'ws_a', 'Noor Hale') as r1 \gset
select throws_ok(format($$select public.attach_in_person_assessment(%L, %L)$$, :'r1', :'coach_a'), '42501', null,
  'not to a member of the workspace who isn''t a client (the coach)');
select throws_ok(format($$select public.attach_in_person_assessment(%L, %L)$$, :'r1', :'stranger'), '42501', null,
  'not to someone outside the workspace');
select throws_ok(format($$select public.attach_in_person_assessment(%L, %L)$$, :'r1', :'a6'), '42501', null,
  'not to a past client');

-- Undo removes only what the link made: a cycle the client already had (empty, after a cancelled draft) stays.
select public.start_assessment(:'ws_a', :'a4', 'initial', true, current_date, null, null, '', array['push_up']) as a4_draft \gset
delete from public.assessments where id = :'a4_draft';
select id as a4_cycle from public.assessment_cycles where client_id = :'a4' \gset
select is(public.attach_in_person_assessment(:'r1', :'a4'), 'initial', 'Noor''s goes into her empty cycle 1');
select is((select cycle_id from public.assessments where id = :'r1'), :'a4_cycle'::uuid, 'the cycle she already had');
select ok(public.detach_in_person_assessment(:'r1'), 'Undo');
select is((select count(*)::int from public.assessment_cycles where id = :'a4_cycle'), 1, 'her own cycle stays');

-- Undo by another workspace's coach does nothing.
select is(public.attach_in_person_assessment(:'r1', :'a4'), 'initial', 'added again');
select tests.act_as(:'coach_b');
select is(public.detach_in_person_assessment(:'r1'), false, 'coach B can''t undo it');
select tests.act_as(:'coach_a');
select is((select client_id from public.assessments where id = :'r1'), :'a4'::uuid, 'it stays Noor''s');

-- Undo once the client was removed: refused, it stays on their (past) page.
select pg_temp.run_in_person(:'ws_a', 'Remi Tate') as r2 \gset
select is(public.attach_in_person_assessment(:'r2', :'a5'), 'initial', 'Remi''s is added');
select pg_temp.as_owner();
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a5';
select tests.act_as(:'coach_a');
select is(public.detach_in_person_assessment(:'r2'), false, 'no Undo once Remi is no longer a client');
select is((select client_id from public.assessments where id = :'r2'), :'a5'::uuid, 'it stays on Remi''s page');

-- A coach session that hasn't done the two-step: nothing.
select pg_temp.run_in_person(:'ws_a', 'Noor Hale') as r3 \gset
select pg_temp.as_owner();
select gen_random_uuid() as s_locked \gset
select tests.act_as_session(:'coach_a', :'s_locked', 'aal1');
select is((select count(*)::int from public.assessments where id = :'r3'), 0, 'two-step locked: can''t read an in-person one');
select throws_ok(format($$select public.start_in_person_assessment(%L, 'Locked Out', current_date, null, null, '', array['push_up'])$$, :'ws_a'),
  '42501', null, 'two-step locked: can''t run one');
select throws_ok(format($$select public.attach_in_person_assessment(%L, %L)$$, :'r3', :'a4'), '42501', null, 'two-step locked: can''t attach');
select is(public.detach_in_person_assessment(:'r1'), false, 'two-step locked: can''t undo');
select throws_ok(format($$insert into public.client_flags (workspace_id, client_id, assessment_id, region, side, type) values (%L, null, %L, 'knee', 'L', 'pain')$$, :'ws_a', :'r3'),
  '42501', null, 'two-step locked: can''t add a flag to it');
select tests.act_as(:'coach_a');
select is((select client_id from public.assessments where id = :'r1'), :'a4'::uuid, 'Noor''s is still hers');

-- ---------- Invite hint ----------
select pg_temp.run_in_person(:'ws_a', 'June Park') as ip4 \gset
select pg_temp.as_owner();
select tests.create_user('ip-june@t.local', 'June Park') as june \gset
select tests.create_invite(:'ws_a', 'ip-june@t.local', 'June Park', :'coach_a', 'ip-june-token') as inv_june \gset
select tests.create_invite(:'ws_b', 'ip-other@t.local', 'Other', :'coach_b', 'ip-other-token') as inv_b \gset
select tests.act_as(:'coach_a');
select throws_ok(format($$update public.assessments set pending_invite_id = %L where id = %L$$, :'inv_b', :'ip4'), '22023', null,
  'an invite of another workspace is refused');
select throws_ok(format($$update public.assessments set pending_invite_id = %L where id = %L$$, :'inv_june', :'ip_draft'), '22023', null,
  'only a finished one waits for an invite');
select lives_ok(format($$update public.assessments set pending_invite_id = %L where id = %L$$, :'inv_june', :'ip4'),
  'the coach keeps it for June''s invite');
select pg_temp.as_owner();
select tests.add_client(:'ws_a', :'june');
select set_config('request.jwt.claims', json_build_object('sub', :'june', 'role', 'authenticated')::text, true);
select lives_ok(format($$update public.client_invites set accepted_at = now(), accepted_by = %L where id = %L$$, :'june', :'inv_june'),
  'June accepts the invite');
select pg_temp.as_owner();
select results_eq(format($$select a.client_id, a.pending_invite_id, c.number from public.assessments a join public.assessment_cycles c on c.id = a.cycle_id where a.id = %L$$, :'ip4'),
  format($$values (%L::uuid, null::uuid, 1)$$, :'june'), 'the waiting assessment is June''s Initial');
select tests.act_as(:'june');
select is((select count(*)::int from public.assessments where id = :'ip4'), 0, 'and June still can''t see it');

select * from finish();
rollback;
