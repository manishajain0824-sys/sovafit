begin;
select plan(98);

-- RLS helpers computed once per query (20261130010000_rls_helpers_once_per_query.sql). Each set helper must list
-- exactly the arguments its yes/no twin answers true for, for every kind of caller: a coach with and without a
-- secure session (two-step), staff, a client, a client of another workspace, a coach who is also a client elsewhere,
-- a client removed from the community, and with the two-step kill switch off. The policies themselves are covered by
-- every other RLS test, which must keep passing unchanged.

-- ---------- Catalog ----------

select ok(to_regprocedure('public.' || f || '()') is not null, f || ' exists')
from unnest(array['my_coach_workspaces', 'my_client_workspaces', 'my_workspaces', 'my_viewable_communities',
  'my_blocked_people', 'readable_people', 'visible_people', 'my_readable_conversations']) f;

select is(
  (select array_agg(p.proname::text || ':' || case when p.prosecdef then 'definer' else 'invoker' end
     order by p.proname::text collate "C")
   from pg_proc p where p.pronamespace = 'public'::regnamespace
     and p.proname in ('my_coach_workspaces', 'my_client_workspaces', 'my_workspaces', 'my_viewable_communities',
       'my_blocked_people', 'readable_people', 'visible_people', 'my_readable_conversations')),
  array['my_blocked_people:invoker', 'my_client_workspaces:invoker', 'my_coach_workspaces:definer',
    'my_readable_conversations:definer', 'my_viewable_communities:definer', 'my_workspaces:invoker',
    'readable_people:definer', 'visible_people:invoker']::text[] collate "C",
  'definer only where the twin is a definer and the caller''s own RLS would hide rows it needs');

select ok((select bool_and(p.provolatile = 's' and p.proconfig @> array['search_path=""']
     and p.prorettype = 'uuid[]'::regtype and p.pronargs = 0)
   from pg_proc p where p.pronamespace = 'public'::regnamespace
     and p.proname in ('my_coach_workspaces', 'my_client_workspaces', 'my_workspaces', 'my_viewable_communities',
       'my_blocked_people', 'readable_people', 'visible_people', 'my_readable_conversations')),
  'all are stable, take no argument, return uuid[] and run with an empty search_path');

select ok((select bool_and(not has_function_privilege('anon', p.oid, 'execute')
     and has_function_privilege('authenticated', p.oid, 'execute')
     and has_function_privilege('service_role', p.oid, 'execute'))
   from pg_proc p where p.pronamespace = 'public'::regnamespace
     and p.proname in ('my_coach_workspaces', 'my_client_workspaces', 'my_workspaces', 'my_viewable_communities',
       'my_blocked_people', 'readable_people', 'visible_people', 'my_readable_conversations')),
  'anon cannot call them; signed-in users and the service role can');

-- The view's check must keep running as the caller (security_hardening.test.sql, I1).
select ok((select not prosecdef and proconfig is not null from pg_proc where oid = 'public.visible_people()'::regprocedure),
  'visible_people runs as the caller and is never inlined');
select ok((select reloptions @> array['security_barrier=true'] from pg_class where oid = 'public.community_profiles'::regclass)
  and pg_get_viewdef('public.community_profiles'::regclass) like '%visible_people()%',
  'community_profiles is still a security_barrier view, filtered by visible_people() once per query');

-- No permissive policy calls a per-row helper that now has a set twin (a new policy should use the twin).
select is(
  (select array_agg(schemaname || '.' || tablename || '.' || policyname order by 1)
   from pg_policies
   where permissive = 'PERMISSIVE' and schemaname in ('public', 'storage')
     and concat(qual, ' ', with_check) ~ '(^|[^_.a-z])(public\.)?(is_coach_of|is_member_of|can_view_community|can_read_profile|can_see_person|can_read_conversation)\('),
  null,
  'permissive policies use the once-per-query set helpers');
select is(
  (select count(*)::int from pg_policies where policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'
     and concat(qual, ' ', with_check) !~ 'coach_locked_workspaces|coach_person_locked'),
  0, 'the restrictive two-step policies still use coach_locked_workspaces');

-- ---------- Index ----------

select has_index('public', 'community_reactions', 'community_reactions_post_idx', array['post_id'],
  'community_reactions has an index on post_id');
select is((select indpred is null from pg_index where indexrelid = 'public.community_reactions_post_idx'::regclass), true,
  'and it is not partial (the feed embed filters on post_id only)');

-- ---------- People and data ----------
-- Ann coaches A (clients Cat, Eve, Dee; staff Sid). Lou coaches L (client Liz) but has no secure session. Bob coaches B
-- (client Dan). Dee coaches D and is Ann's client. Eve was removed from A's community. Cat blocked Eve.

select tests.create_user('ann@set.test', 'Ann Coach') as ann \gset
select tests.create_user('sid@set.test', 'Sid Staff') as sid \gset
select tests.create_user('cat@set.test', 'Cat Client') as cat \gset
select tests.create_user('eve@set.test', 'Eve Client') as eve \gset
select tests.create_user('dee@set.test', 'Dee Coach') as dee \gset
select tests.create_user('lou@set.test', 'Lou Coach') as lou \gset
select tests.create_user('liz@set.test', 'Liz Client') as liz \gset
select tests.create_user('bob@set.test', 'Bob Coach') as bob \gset
select tests.create_user('dan@set.test', 'Dan Client') as dan \gset
select tests.create_workspace('A', :'ann') as ws_a \gset
select tests.create_workspace('L', :'lou') as ws_l \gset
select tests.create_workspace('B', :'bob') as ws_b \gset
select tests.create_workspace('D', :'dee') as ws_d \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'sid', 'staff');
select tests.add_client(:'ws_a', :'cat');
select tests.add_client(:'ws_a', :'eve');
select tests.add_client(:'ws_a', :'dee');
select tests.add_client(:'ws_l', :'liz');
select tests.add_client(:'ws_b', :'dan');

select id as comm_a from public.communities where workspace_id = :'ws_a' and is_default \gset
select id as comm_l from public.communities where workspace_id = :'ws_l' and is_default \gset
select id as comm_b from public.communities where workspace_id = :'ws_b' and is_default \gset

insert into public.community_posts (community_id, workspace_id, author_id, body)
values (:'comm_a', :'ws_a', :'eve', 'Eve posts') returning id as p_eve \gset
insert into public.community_posts (community_id, workspace_id, author_id, body)
values (:'comm_a', :'ws_a', :'dee', 'Dee posts') returning id as p_dee \gset
insert into public.community_posts (community_id, workspace_id, author_id, body)
values (:'comm_l', :'ws_l', :'liz', 'Liz posts');
insert into public.community_posts (community_id, workspace_id, author_id, body)
values (:'comm_b', :'ws_b', :'dan', 'Dan posts') returning id as p_dan \gset
insert into public.community_comments (post_id, community_id, workspace_id, author_id, body)
values (:'p_dee', :'comm_a', :'ws_a', :'cat', 'Cat comments');
insert into public.community_reactions (post_id, community_id, workspace_id, user_id, reaction)
values (:'p_dee', :'comm_a', :'ws_a', :'sid', 'heart');
insert into public.community_blocks (workspace_id, blocker_id, blocked_id) values (:'ws_a', :'cat', :'eve');
update public.community_members set removed_at = now(), removed_by = :'ann'
where community_id = :'comm_a' and user_id = :'eve';

insert into public.conversations (workspace_id, client_id) values (:'ws_a', :'cat');
insert into public.conversations (workspace_id, client_id) values (:'ws_a', :'dee');
insert into public.conversations (workspace_id, client_id) values (:'ws_l', :'liz');
insert into public.conversations (workspace_id, client_id) values (:'ws_b', :'dan');

-- Everything there is, to ask the yes/no helpers about (read here, as postgres).
select array_agg(id) as all_ws from public.workspaces \gset
select array_agg(id) as all_comm from public.communities \gset
select array_agg(id) as all_people from public.profiles \gset
select array_agg(id) as all_conv from public.conversations \gset

-- One check per helper for the current caller: the set equals { x : yes/no helper(x) }.
create function pg_temp.sorted(a uuid[]) returns uuid[] language sql immutable as
  $$ select coalesce(array_agg(x order by x), '{}') from unnest(a) x $$;
grant execute on function pg_temp.sorted(uuid[]) to authenticated;

create function pg_temp.check_all(who text, all_ws uuid[], all_comm uuid[], all_people uuid[], all_conv uuid[])
returns setof text language plpgsql as $$
begin
  return next is(pg_temp.sorted(public.my_coach_workspaces()),
    pg_temp.sorted(array(select w from unnest(all_ws) w where public.is_coach_of(w))),
    who || ': my_coach_workspaces = is_coach_of');
  return next is(pg_temp.sorted(public.my_client_workspaces()),
    pg_temp.sorted(array(select w from unnest(all_ws) w where public.is_client_in(w, auth.uid()))),
    who || ': my_client_workspaces = is_client_in(ws, me)');
  return next is(pg_temp.sorted(public.my_workspaces()),
    pg_temp.sorted(array(select w from unnest(all_ws) w where public.is_member_of(w))),
    who || ': my_workspaces = is_member_of');
  return next is(pg_temp.sorted(public.my_viewable_communities()),
    pg_temp.sorted(array(select c from unnest(all_comm) c where public.can_view_community(c))),
    who || ': my_viewable_communities = can_view_community');
  return next is(pg_temp.sorted(public.readable_people()),
    pg_temp.sorted(array(select p from unnest(all_people) p where public.can_read_profile(p))),
    who || ': readable_people = can_read_profile');
  return next is(pg_temp.sorted(array(select distinct x from unnest(public.visible_people()) x)),
    pg_temp.sorted(array(select p from unnest(all_people) p where public.can_see_person(p))),
    who || ': visible_people = can_see_person');
  return next is(pg_temp.sorted(public.my_readable_conversations()),
    pg_temp.sorted(array(select c from unnest(all_conv) c where public.can_read_conversation(c))),
    who || ': my_readable_conversations = can_read_conversation');
  -- my_client_workspaces and my_workspaces run as the caller: they rely on everyone reading their own membership rows.
  return next is((select count(*)::int from public.workspace_members m where m.user_id = auth.uid()),
    (select count(*)::int from unnest(all_ws) w where public.is_member_of(w)),
    who || ': sees every one of their own workspace_members rows');
  return next ok(not exists (select 1 from unnest(all_ws) w, unnest(all_people) p
      where public.has_blocked(w, p) and not p = any (public.my_blocked_people())),
    who || ': my_blocked_people holds everyone has_blocked is true for');
end;
$$;
grant execute on function pg_temp.check_all(text, uuid[], uuid[], uuid[], uuid[]) to authenticated;
\set check_all 'select pg_temp.check_all(:''who'', :''all_ws'', :''all_comm'', :''all_people'', :''all_conv''); reset role;'

\set who 'coach with a secure session'
select tests.act_as(:'ann');
:check_all
\set who 'staff'
select tests.act_as(:'sid');
:check_all
\set who 'client'
select tests.act_as(:'cat');
:check_all
\set who 'client removed from the community'
select tests.act_as(:'eve');
:check_all
\set who 'coach who is also a client'
select tests.act_as(:'dee');
:check_all
\set who 'coach without a secure session'
select tests.act_as_session(:'lou', gen_random_uuid());
:check_all
\set who 'client of another coach'
select tests.act_as(:'dan');
:check_all

-- Spot checks of the actual values (so "equal" can't mean "both empty").
select tests.act_as(:'ann');
select is(public.my_coach_workspaces(), array[:'ws_a']::uuid[], 'Ann coaches A');
reset role;
select tests.act_as_session(:'lou', gen_random_uuid());
select is(public.my_coach_workspaces(), '{}'::uuid[], 'Lou without a secure session coaches nothing');
reset role;
select tests.act_as(:'dee');
select is(pg_temp.sorted(public.my_workspaces()), pg_temp.sorted(array[:'ws_a', :'ws_d']::uuid[]), 'Dee belongs to A and D');
select is(public.my_client_workspaces(), array[:'ws_a']::uuid[], 'Dee is a client of A only');
reset role;
select tests.act_as(:'cat');
select is(public.my_blocked_people(), array[:'eve']::uuid[], 'Cat blocked Eve');
select ok(:'eve' = any (public.visible_people()) and :'sid' = any (public.visible_people())
  and not :'dan' = any (public.visible_people()), 'Cat sees Eve (blocked) and Sid (reacted), not Dan');
reset role;

-- Kill switch off: every coach session counts as secure again, in both twins alike.
update public.app_config set coach_db_two_step = false;
\set who 'coach without a secure session, kill switch off'
select tests.act_as_session(:'lou', gen_random_uuid());
:check_all
select tests.act_as_session(:'lou', gen_random_uuid());
select is(public.my_coach_workspaces(), array[:'ws_l']::uuid[], 'kill switch off: Lou coaches L again');
reset role;
update public.app_config set coach_db_two_step = true;

-- Signed out: nothing.
select tests.act_as_anon();
select throws_ok('select public.my_coach_workspaces()', '42501', null, 'anon cannot call the helpers');
reset role;
select set_config('request.jwt.claims', '', true);
select is(public.my_coach_workspaces() || public.my_workspaces() || public.readable_people(), '{}'::uuid[],
  'no caller (service role, cron): every list is empty');

select * from finish();
rollback;
