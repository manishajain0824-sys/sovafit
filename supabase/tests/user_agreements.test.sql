begin;
select plan(75);

-- Who agreed to which version of which text (20261229110000_user_agreements.sql). Per person: nobody else, not even
-- the person's coach, reads or writes their rows, and nobody edits them.
select tests.create_user('ua-coach@t.local', 'Dana Coach') as coach \gset
select tests.create_workspace('UA Coaching', :'coach') as ws \gset
select tests.create_user('ua-staff@t.local', 'Stan Staff') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff');
select tests.create_user('ua-sam@t.local', 'Sam Lee') as sam \gset
select tests.add_client(:'ws', :'sam');
select tests.create_user('ua-kim@t.local', 'Kim Park') as kim \gset
select tests.add_client(:'ws', :'kim');
select tests.create_user('ua-other@t.local', 'Olly Other') as other_coach \gset
select tests.create_workspace('UA Other', :'other_coach') as ws_b \gset
select tests.create_user('ua-solo@t.local', 'Sol O') as solo \gset
select tests.create_user('ua-new@t.local', 'New Person') as newbie \gset
select tests.create_user('ua-newcoach@t.local', 'New Coach') as newcoach \gset
select tests.create_user('ua-norefunds@t.local', 'Nora Refunds') as norefunds \gset

-- Versions of the test's own, so a new real version never breaks this file. Known for 60 days; v2 for 2 days.
insert into public.agreement_versions (kind, version, added_at)
select k, 'test-1', now() - interval '60 days' from unnest(array['terms', 'privacy', 'refunds', 'health_data']) k;
insert into public.agreement_versions (kind, version, added_at) values ('terms', 'test-2', now() - interval '2 days');
\set client '{"terms":"test-1","privacy":"test-1","health_data":"test-1"}'
\set coach_texts '{"terms":"test-1","privacy":"test-1","refunds":"test-1"}'

-- Shape and grants ----------------------------------------------------------------------------------------------------
select ok((select bool_and(c.relrowsecurity) from pg_class c
  where c.oid in ('public.user_agreements'::regclass, 'public.agreement_versions'::regclass)), 'RLS is on for both tables');
select is((select array_agg(policyname::text || ':' || cmd) from pg_policies where schemaname = 'public'
  and tablename in ('user_agreements', 'agreement_versions')), array['user_agreements_select_own:SELECT'],
  'one policy only: a person reads their own rows');
select is((select array_agg(r || ' ' || t || ' ' || p order by r, t, p)
  from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['user_agreements', 'agreement_versions']) t,
    unnest(array['select', 'insert', 'update', 'delete', 'truncate']) p
  where has_table_privilege(r, 'public.' || t, p)),
  array['authenticated user_agreements select', 'service_role agreement_versions select', 'service_role user_agreements select'],
  'nobody writes the tables directly, not even the server');
select ok((select bool_and(p.prosecdef and p.proconfig = array['search_path=""']) from pg_proc p where p.oid in (
  'private.save_agreements(uuid,jsonb,text,timestamptz)'::regprocedure, 'public.save_my_agreements(jsonb,text,timestamptz)'::regprocedure,
  'public.record_agreements_for(uuid,jsonb,text)'::regprocedure)), 'the functions are security definer with an empty search_path');
select is((select array_agg(r || ' ' || f order by r, f)
  from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['private.save_agreements(uuid,jsonb,text,timestamptz)',
    'public.save_my_agreements(jsonb,text,timestamptz)', 'public.record_agreements_for(uuid,jsonb,text)']) f
  where has_function_privilege(r, f, 'execute')),
  array['authenticated public.save_my_agreements(jsonb,text,timestamptz)', 'service_role public.record_agreements_for(uuid,jsonb,text)'],
  'the app calls only its own function, the server only its own');
select is((select count(distinct kind)::int from public.agreement_versions where version not like 'test-%'), 4,
  'every text has a real version');

-- A client saves and reads their own ------------------------------------------------------------------------------------
select tests.act_as(:'sam');
select lives_ok(format('select public.save_my_agreements(%L, %L, %L)', :'client', 'existing_client', now() - interval '3 days'),
  'a client saves their agreement');
select is((select array_agg(kind || ':' || version || ':' || source order by kind) from public.user_agreements where user_id = :'sam'),
  array['health_data:test-1:existing_client', 'privacy:test-1:existing_client', 'terms:test-1:existing_client'], 'and reads it back');
select ok((select bool_and(agreed_at = now() - interval '3 days' and recorded_at = now()) from public.user_agreements),
  'the phone''s time is kept, next to the server''s own time');
select lives_ok(format('select public.save_my_agreements(%L, %L, %L)', :'client', 'join', now() - interval '1 day'), 'sent again: fine');
select ok((select count(*) = 3 and bool_and(agreed_at = now() - interval '3 days' and source = 'existing_client') from public.user_agreements),
  'no second row, and the time and source stay as they were');
select lives_ok(format('select public.save_my_agreements(%L, %L)', '{"terms":"test-2"}', 'existing_client'), 'a new version');
select is((select array_agg(version order by version) from public.user_agreements where kind = 'terms'), array['test-1', 'test-2'],
  'adds a row and keeps the old one');

-- Refused input -------------------------------------------------------------------------------------------------------
select throws_ok($$select public.save_my_agreements('{"marketing":"test-1"}', 'existing_client')$$, '22023', 'Unknown text or version.', 'an unknown text');
select throws_ok($$select public.save_my_agreements('{"terms":"test-9"}', 'existing_client')$$, '22023', 'Unknown text or version.', 'an unknown version');
select throws_ok($$select public.save_my_agreements('{"privacy":"test-2"}', 'existing_client')$$, '22023', 'Unknown text or version.', 'another text''s version');
select throws_ok($$select public.save_my_agreements('{"terms":null}', 'existing_client')$$, '22023', 'Unknown text or version.', 'no version');
select throws_ok($$select public.save_my_agreements('{"terms":["test-1"]}', 'existing_client')$$, '22023', 'Unknown text or version.', 'a list as the version');
select throws_ok($$select public.save_my_agreements('{}', 'existing_client')$$, '22023', 'Nothing to agree to.', 'an empty agreement');
select throws_ok($$select public.save_my_agreements('["terms"]', 'existing_client')$$, '22023', 'Nothing to agree to.', 'a list');
select throws_ok($$select public.save_my_agreements(null, 'existing_client')$$, '22023', 'Nothing to agree to.', 'null');
select throws_ok($$select public.save_my_agreements('{"terms":"test-1"}', 'admin')$$, '22023', 'Unknown source.', 'an unknown source');
select throws_ok($$select public.save_my_agreements('{"terms":"test-1"}', null)$$, '22023', 'Unknown source.', 'no source');

-- Direct writes, their own rows included --------------------------------------------------------------------------------
select throws_ok(format('insert into public.user_agreements (user_id, kind, version, agreed_at, source) values (%L, %L, %L, now(), %L)',
  :'sam', 'refunds', 'test-1', 'join'), '42501', null, 'no direct insert');
select throws_ok('update public.user_agreements set agreed_at = now()', '42501', null, 'no edit');
select throws_ok('delete from public.user_agreements', '42501', null, 'no delete');
select throws_ok('select * from public.agreement_versions', '42501', null, 'the version list is not readable by the app');
select throws_ok(format('select public.record_agreements_for(%L, %L, %L)', :'kim', :'client', 'join'), '42501', null,
  'the server''s function is closed to the app');
select throws_ok(format('select private.save_agreements(%L, %L, %L, null)', :'kim', :'client', 'join'), '42501', null, 'and the inner one');
reset role;

-- All or nothing.
select tests.act_as(:'kim');
select throws_ok($$select public.save_my_agreements('{"terms":"test-1","privacy":"nope"}', 'existing_client')$$, '22023', null, 'one bad version');
select is((select count(*)::int from public.user_agreements), 0,
  'saves nothing of the rest; and another client of the same coach sees none of Sam''s rows');
reset role;

-- The time ------------------------------------------------------------------------------------------------------------
create function tests.ua_time(p_user uuid, p_version text, p_at timestamptz) returns timestamptz language plpgsql as $$
declare v timestamptz;
begin
  delete from public.user_agreements where user_id = p_user;
  perform tests.act_as(p_user);
  perform public.save_my_agreements(jsonb_build_object('terms', p_version), 'existing_client', p_at);
  reset role;
  select agreed_at into v from public.user_agreements where user_id = p_user;
  return v;
end $$;
select is(tests.ua_time(:'kim', 'test-1', now() + interval '2 hours'), now(), 'a future time becomes now');
select is(tests.ua_time(:'kim', 'test-1', 'infinity'), now(), 'however far');
select is(tests.ua_time(:'kim', 'test-1', null), now(), 'no time: the server''s');
select is(tests.ua_time(:'kim', 'test-1', now() - interval '30 days'), now() - interval '30 days', '30 days back is kept');
select is(tests.ua_time(:'kim', 'test-1', now() - interval '30 days 1 second'), now(), 'longer ago is not believed: the server''s time');
select is(tests.ua_time(:'kim', 'test-1', '-infinity'), now(), 'nor a phone with no date at all');
select is(tests.ua_time(:'kim', 'test-2', now() - interval '3 days'), now(), 'nor a time before that version existed');
select is(tests.ua_time(:'kim', 'test-2', now() - interval '1 day'), now() - interval '1 day', 'after it existed is kept');
delete from public.user_agreements where user_id = :'kim';

-- Everyone else reads nothing -------------------------------------------------------------------------------------------
select tests.act_as(:'coach');
select is((select count(*)::int from public.user_agreements), 0, 'the client''s coach (two-step done) reads nothing');
select throws_ok(format('select public.record_agreements_for(%L, %L, %L)', :'kim', :'client', 'join'), '42501', null, 'and records nothing for a client');
select throws_ok('delete from public.user_agreements', '42501', null, 'nor deletes');
reset role;
select tests.act_as(:'staff');
select is((select count(*)::int from public.user_agreements), 0, 'staff read nothing');
reset role;
select tests.act_as(:'other_coach');
select is((select count(*)::int from public.user_agreements), 0, 'a coach in another workspace reads nothing');
reset role;
select tests.act_as_anon();
select throws_ok('select * from public.user_agreements', '42501', null, 'signed out: no reading');
select throws_ok(format('select public.save_my_agreements(%L, %L)', :'client', 'join'), '42501', null, 'signed out: no saving');
select throws_ok(format('select public.record_agreements_for(%L, %L, %L)', :'kim', :'client', 'join'), '42501', null, 'signed out: not for someone else');
reset role;
-- A token without a person in it.
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok(format('select public.save_my_agreements(%L, %L)', :'client', 'join'), '42501', 'Sign in first.', 'no person: refused');
reset role;

-- A coach before two-step (on /set-password) ------------------------------------------------------------------------------
select tests.act_as_session(:'coach', gen_random_uuid(), 'aal1');
select is((select count(*)::int from public.workspace_members where user_id = :'sam'), 0, 'without two-step a coach sees no client');
select lives_ok(format('select public.save_my_agreements(%L, %L)', :'coach_texts', 'coach_invite'), 'but saves their own agreement');
select is((select array_agg(user_id::text || ':' || kind || ':' || source order by kind) from public.user_agreements),
  array[:'coach' || ':privacy:coach_invite', :'coach' || ':refunds:coach_invite', :'coach' || ':terms:coach_invite'],
  'and reads back their own rows, and only those');
reset role;
select tests.act_as(:'other_coach');
select lives_ok(format('select public.save_my_agreements(%L, %L)', :'coach_texts', 'existing_coach'), 'a coach who already had an account can agree too');
select is((select count(*)::int from public.user_agreements where source = 'existing_coach'), 3, 'three rows');
reset role;

-- Only what the page showed: a page without the refund policy saves terms and privacy, and nothing is added for it.
\set two_texts '{"terms":"test-1","privacy":"test-1"}'
create function tests.ua_kinds(p_user uuid) returns text[] language sql as
  $$ select array_agg(kind order by kind) from public.user_agreements where user_id = p_user $$;
set local role service_role;
select lives_ok(format('select public.record_agreements_for(%L, %L, %L)', :'norefunds', :'two_texts', 'coach_signup'),
  'a coach''s sign-up without the refund policy is saved');
reset role;
select is(tests.ua_kinds(:'norefunds'), array['privacy', 'terms'], 'as terms and privacy only');
delete from public.user_agreements where user_id = :'norefunds';
select tests.act_as_session(:'norefunds', gen_random_uuid(), 'aal1');
select lives_ok(format('select public.save_my_agreements(%L, %L)', :'two_texts', 'coach_invite'), 'the same for a coach we invited');
select is(tests.ua_kinds(:'norefunds'), array['privacy', 'terms'], 'terms and privacy only');
select lives_ok(format('select public.save_my_agreements(%L, %L)', '{"refunds":"test-1"}', 'existing_coach'), 'refunds can follow once the page opens');
select is(tests.ua_kinds(:'norefunds'), array['privacy', 'refunds', 'terms'], 'as its own row');
reset role;
delete from public.user_agreements where user_id = :'norefunds';
select tests.act_as(:'norefunds');
select public.save_my_agreements(:'two_texts', 'existing_coach');
select is(tests.ua_kinds(:'norefunds'), array['privacy', 'terms'], 'and the same for a coach who already had an account');
reset role;

-- No coach, removed, paused -------------------------------------------------------------------------------------------------
select tests.act_as(:'solo');
select lives_ok(format('select public.save_my_agreements(%L, %L)', :'client', 'existing_client'), 'someone with no coach yet can agree');
select is((select count(*)::int from public.user_agreements), 3, 'and read it');
reset role;
delete from public.workspace_members where user_id = :'sam';
select tests.act_as(:'sam');
select is((select count(*)::int from public.user_agreements), 4, 'a removed client keeps and reads their rows');
select lives_ok(format('select public.save_my_agreements(%L, %L)', '{"refunds":"test-1"}', 'existing_client'), 'and can still agree');
reset role;
update public.app_config set billing_enforced = true, billing_lock_min_build = 30, ios_min_build = 30;
insert into public.paused_clients (workspace_id, user_id) values (:'ws', :'kim') on conflict do nothing;
select tests.act_as(:'kim');
select is(public.my_locked_workspaces(), array[:'ws'::uuid], 'Kim is paused');
select lives_ok(format('select public.save_my_agreements(%L, %L)', :'client', 'existing_client'), 'a paused client can agree');
select is((select count(*)::int from public.user_agreements), 3, 'and read it');
reset role;

-- The server, right after making the account ----------------------------------------------------------------------------
set local role service_role;
select lives_ok(format('select public.record_agreements_for(%L, %L, %L)', :'newbie', :'client', 'join'), 'a join is saved with the account');
select lives_ok(format('select public.record_agreements_for(%L, %L, %L)', :'newcoach', :'coach_texts', 'coach_signup'), 'and a coach''s sign-up');
select throws_ok(format('select public.record_agreements_for(%L, %L, %L)', :'newcoach', :'coach_texts', 'coach_invite'), '42501', null,
  'never on behalf of a coach we invited');
select throws_ok(format('select public.record_agreements_for(%L, %L, %L)', gen_random_uuid(), :'client', 'join'), '22023', 'No such account.', 'nor for nobody');
reset role;
update auth.users set last_sign_in_at = now() where id = :'newbie';
set local role service_role;
select throws_ok(format('select public.record_agreements_for(%L, %L, %L)', :'newbie', '{"terms":"test-2"}', 'join'), '42501',
  'Only the person can agree for an account in use.', 'nor once someone has signed in to the account');
reset role;
select ok((select count(*) = 3 and bool_and(agreed_at = now() and recorded_at = now()) from public.user_agreements where user_id = :'newbie'),
  'the join has three rows, with the server''s time');

-- Gone with the account; a used version stays ------------------------------------------------------------------------------
select set_config('request.jwt.claims', '', true); -- Auth deletes accounts, not a signed-in person
delete from auth.users where id = :'newbie';
select is((select count(*)::int from public.user_agreements where user_id = :'newbie'), 0, 'deleting the account deletes its rows');
select throws_ok($$delete from public.agreement_versions where kind = 'terms' and version = 'test-1'$$, '23503', null,
  'a version someone agreed to can''t be removed');

select * from finish();
rollback;
