begin;
select plan(17);

select tests.create_user('sex-coach@t.local', 'Dana Coach') as coach \gset
select tests.create_workspace('Sex Coaching', :'coach') as ws \gset
select tests.create_user('sex-sam@t.local', 'Sam Lee') as sam \gset
select tests.add_client(:'ws', :'sam');
select tests.create_user('sex-kim@t.local', 'Kim Park') as kim \gset
select tests.add_client(:'ws', :'kim');
select tests.create_user('sex-other@t.local', 'Olly Other') as other_coach \gset
select tests.create_workspace('Other Coaching', :'other_coach') as ws_b \gset
select tests.create_user('sex-bo@t.local', 'Bo B') as bo \gset
select tests.add_client(:'ws_b', :'bo');

-- Shape -------------------------------------------------------------------------------------------------------------
select col_type_is('public', 'profiles', 'sex', 'text', 'profiles.sex is text');
select col_is_null('public', 'profiles', 'sex', 'sex is optional');
select ok(not has_column_privilege('authenticated', 'public.profiles', 'sex', 'select'),
  'authenticated cannot select sex directly (read through profile_sexes)');
select ok(has_column_privilege('authenticated', 'public.profiles', 'sex', 'update'),
  'authenticated may update sex (own row, profiles_update_own)');
select ok(not has_function_privilege('anon', 'public.profile_sexes(uuid[])', 'execute'), 'anon cannot call profile_sexes');

-- The person writes and reads their own --------------------------------------------------------------------------
select tests.act_as(:'sam');
select lives_ok(format('update public.profiles set sex = %L where id = %L', 'female', :'sam'), 'a client sets their own sex');
select is((select sex from public.profile_sexes(array[:'sam'::uuid])), 'female', 'and reads it back');
select lives_ok(format('update public.profiles set sex = %L where id = %L', 'prefer_not_to_say', :'sam'), 'prefer not to say is allowed');
select throws_ok(format('update public.profiles set sex = %L where id = %L', 'other', :'sam'), '23514', null, 'other values are refused');
select lives_ok(format('update public.profiles set sex = null where id = %L', :'sam'), 'it can be cleared');
update public.profiles set sex = 'female' where id = :'sam';
with u as (update public.profiles set sex = 'male' where id = :'kim' returning 1)
select is((select count(*)::int from u), 0, 'a client cannot set another client''s sex');
reset role;
update public.profiles set sex = 'male' where id = :'kim';
update public.profiles set sex = 'male' where id = :'coach';
update public.profiles set sex = 'female' where id = :'bo';

-- A client sees nobody else's ------------------------------------------------------------------------------------
select tests.act_as(:'sam');
select is((select count(*)::int from public.profile_sexes(array[:'kim'::uuid, :'coach'::uuid, :'bo'::uuid])), 0,
  'a client reads neither another client''s nor their coach''s sex');
reset role;

-- The coach reads their clients', not another workspace's ------------------------------------------------------
select tests.act_as(:'coach');
select is(
  (select array_agg(person_id::text || '=' || sex order by sex) from public.profile_sexes(array[:'sam'::uuid, :'kim'::uuid])),
  array[:'sam' || '=female', :'kim' || '=male'],
  'the coach reads their clients'' sex');
select is((select count(*)::int from public.profile_sexes(array[:'bo'::uuid])), 0, 'not a client of another workspace');
reset role;

select tests.act_as_session(:'coach', gen_random_uuid(), 'aal1');
select is((select count(*)::int from public.profile_sexes(array[:'sam'::uuid])), 0, 'a coach session without two-step reads nothing');
reset role;

select tests.act_as(:'other_coach');
select is((select count(*)::int from public.profile_sexes(array[:'sam'::uuid, :'kim'::uuid])), 0, 'a coach of another workspace reads none');
reset role;

-- Deleting the account removes it.
delete from auth.users where id = :'sam';
select is((select count(*)::int from public.profiles where id = :'sam'), 0, 'deleting the account removes it');

select * from finish();
rollback;
