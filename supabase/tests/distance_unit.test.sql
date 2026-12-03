begin;
select plan(9);

select tests.create_user('du-coach@t.local', 'Dana Coach') as coach \gset
select tests.create_workspace('DU Coaching', :'coach') as ws \gset
select tests.create_user('du-sam@t.local', 'Sam Lee') as sam \gset
select tests.add_client(:'ws', :'sam');
select tests.create_user('du-kim@t.local', 'Kim Park') as kim \gset
select tests.add_client(:'ws', :'kim');

-- Nullable, no default: existing and new accounts keep deriving distance as before.
select col_is_null('public', 'profiles', 'distance_unit', 'distance_unit is nullable (null = derive as before)');
select col_hasnt_default('public', 'profiles', 'distance_unit', 'distance_unit has no default, so nobody is switched silently');
select is((select distance_unit from public.profiles where id = :'sam'), null, 'a new account starts with no distance choice');

select tests.act_as(:'sam');
with u as (update public.profiles set distance_unit = 'km' where id = :'sam' returning 1)
select is((select count(*)::int from u), 1, 'a client can set their own distance unit');
with u as (update public.profiles set distance_unit = 'km' where id = :'kim' returning 1)
select is((select count(*)::int from u), 0, 'a client cannot change another client''s distance unit');
with u as (update public.profiles set distance_unit = 'km' where id = :'coach' returning 1)
select is((select count(*)::int from u), 0, 'a client cannot change their coach''s distance unit');
select throws_ok(format('update public.profiles set distance_unit = %L where id = %L', 'yd', :'sam'), '23514', null,
  'distance_unit must be km or mi');
-- Lifting in pounds and running in kilometres together, the whole point.
update public.profiles set units = 'lb', distance_unit = 'km' where id = :'sam';
update public.profiles set distance_unit = null where id = :'sam';
reset role;
select is((select distance_unit from public.profiles where id = :'sam'), null, 'a client can clear the choice back to derived');

select tests.act_as(:'coach');
update public.profiles set units = 'lb', distance_unit = 'km' where id = :'coach';
reset role;
select is((select units || '/' || distance_unit from public.profiles where id = :'coach'), 'lb/km',
  'a coach can keep pounds for weight and kilometres for distance');

select * from finish();
rollback;
