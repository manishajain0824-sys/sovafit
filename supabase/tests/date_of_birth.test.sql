begin;
select plan(25);

select tests.create_user('dob-coach@t.local', 'Dana Coach') as coach \gset
select tests.create_workspace('DOB Coaching', :'coach') as ws \gset
select tests.create_user('dob-sam@t.local', 'Sam Lee') as sam \gset
select tests.add_client(:'ws', :'sam');
select tests.create_user('dob-kim@t.local', 'Kim Park') as kim \gset
select tests.add_client(:'ws', :'kim');
select tests.create_user('dob-other@t.local', 'Olly Other') as other_coach \gset
select tests.create_workspace('Other Coaching', :'other_coach') as ws_b \gset
select tests.create_user('dob-bo@t.local', 'Bo B') as bo \gset
select tests.add_client(:'ws_b', :'bo');

-- Shape -------------------------------------------------------------------------------------------------------------
select col_type_is('public', 'profiles', 'date_of_birth', 'date', 'profiles.date_of_birth is a date');
select col_is_null('public', 'profiles', 'date_of_birth', 'date_of_birth is nullable (existing accounts have none)');
select ok(not has_column_privilege('authenticated', 'public.profiles', 'date_of_birth', 'select'),
  'authenticated cannot select date_of_birth directly (read through birth_dates)');
select ok(has_column_privilege('authenticated', 'public.profiles', 'date_of_birth', 'update'),
  'authenticated may update date_of_birth (own row, profiles_update_own)');
select is(
  (select array_agg(column_name::text order by column_name) from information_schema.columns c
   where c.table_schema = 'public' and c.table_name = 'profiles' and c.column_name not in ('date_of_birth', 'sex', 'workout_level')
     and not has_column_privilege('authenticated', 'public.profiles', c.column_name, 'select')),
  null,
  'every other profiles column stays readable (a new column needs its own grant select; sex and workout_level are private too)');
select ok(not has_function_privilege('anon', 'public.birth_dates(uuid[])', 'execute'), 'anon cannot call birth_dates');

-- The person writes and reads their own --------------------------------------------------------------------------
select tests.act_as(:'sam');
select lives_ok(format('update public.profiles set date_of_birth = %L where id = %L', '1990-03-07', :'sam'),
  'a client sets their own date of birth');
select is((select date_of_birth from public.birth_dates(array[:'sam'::uuid])), '1990-03-07'::date, 'and reads it back');
select throws_ok(format('update public.profiles set date_of_birth = %L where id = %L', (current_date - interval '17 years')::date, :'sam'),
  '23514', 'Sovafit is for adults 18 and over.', 'under 18 is refused');
select throws_ok(format('update public.profiles set date_of_birth = %L where id = %L', '1899-12-31', :'sam'),
  '23514', 'Enter a real date of birth.', 'before 1900 is refused');
select throws_ok(format('update public.profiles set date_of_birth = %L where id = %L', current_date + 1, :'sam'),
  '23514', 'Enter a real date of birth.', 'a future date is refused');
select lives_ok(format('update public.profiles set date_of_birth = %L where id = %L', (current_date - interval '18 years')::date, :'sam'),
  'exactly 18 today is allowed');
update public.profiles set date_of_birth = '1990-03-07' where id = :'sam';
select throws_ok(format('select date_of_birth from public.profiles where id = %L', :'sam'), '42501', null,
  'even their own column is not selectable directly');
with u as (update public.profiles set date_of_birth = '1980-01-01' where id = :'kim' returning 1)
select is((select count(*)::int from u), 0, 'a client cannot set another client''s date of birth');
reset role;
update public.profiles set date_of_birth = '1985-05-05' where id = :'kim';
update public.profiles set date_of_birth = '1975-01-01' where id = :'coach';
update public.profiles set date_of_birth = '1995-09-09' where id = :'bo';

-- A client sees nobody else's ------------------------------------------------------------------------------------
select tests.act_as(:'sam');
select is((select count(*)::int from public.birth_dates(array[:'kim'::uuid, :'coach'::uuid, :'bo'::uuid])), 0,
  'a client reads neither another client''s nor their coach''s date of birth');
reset role;

-- The coach reads their clients', not another workspace's ------------------------------------------------------
select tests.act_as(:'coach');
select is(
  (select array_agg(person_id::text || '=' || date_of_birth::text order by date_of_birth) from public.birth_dates(array[:'sam'::uuid, :'kim'::uuid])),
  array[:'kim' || '=1985-05-05', :'sam' || '=1990-03-07'],
  'the coach reads their clients'' dates of birth');
select is((select count(*)::int from public.birth_dates(array[:'bo'::uuid])), 0, 'not a client of another workspace');
with u as (update public.profiles set date_of_birth = '1980-01-01' where id = :'sam' returning 1)
select is((select count(*)::int from u), 0, 'the coach cannot change a client''s date of birth');
reset role;

-- Without the coach's two-step (no vouched session), nothing.
select tests.act_as_session(:'coach', gen_random_uuid(), 'aal1');
select is((select count(*)::int from public.birth_dates(array[:'sam'::uuid])), 0, 'a coach session without two-step reads nothing');
reset role;

-- The other coach reads none of this workspace's.
select tests.act_as(:'other_coach');
select is((select count(*)::int from public.birth_dates(array[:'sam'::uuid, :'kim'::uuid])), 0,
  'a coach of another workspace reads none');
reset role;

-- A staff coach of the workspace reads it too (two-step done), not without two-step.
select tests.create_user('dob-staff@t.local', 'Stef Staff') as staff \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws', :'staff', 'staff');
select tests.act_as(:'staff');
select is((select date_of_birth from public.birth_dates(array[:'sam'::uuid])), '1990-03-07'::date, 'a staff coach reads a client''s date of birth');
reset role;
select tests.act_as_session(:'staff', gen_random_uuid(), 'aal1');
select is((select count(*)::int from public.birth_dates(array[:'sam'::uuid])), 0, 'a staff coach without two-step reads nothing');
reset role;

-- A removed client is no longer readable by the old coach.
delete from public.workspace_members where workspace_id = :'ws' and user_id = :'kim';
select tests.act_as(:'coach');
select is((select count(*)::int from public.birth_dates(array[:'kim'::uuid])), 0, 'a removed client''s date of birth is no longer readable');
reset role;

-- Service role (Edge Functions) goes through the same check.
set local role service_role;
select throws_ok(format('update public.profiles set date_of_birth = %L where id = %L', (current_date - interval '10 years')::date, :'bo'),
  '23514', 'Sovafit is for adults 18 and over.', 'the service role (accept-invite, sign-up) is refused under 18 too');
reset role;

-- Deleting the account removes it.
delete from auth.users where id = :'sam';
select is((select count(*)::int from public.profiles where id = :'sam'), 0, 'deleting the account removes the date of birth');

select * from finish();
rollback;
