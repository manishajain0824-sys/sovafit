begin;
select plan(9);

-- has_progress_photos: lets a paused client's paused screen know whether to offer "turn off and delete my photos"
-- (a paused client reads no rows through RLS). Own rows only, per workspace; anon denied.

select tests.create_user('ppp-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('ppp-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('ppp-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('ppp-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('ppp-a3@t.local', 'Client A3') as a3 \gset
select tests.create_workspace('PPP A', :'coach_a') as ws_a \gset
select tests.create_workspace('PPP B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.create_user('ppp-b1@t.local', 'Client B1') as b1 \gset
select tests.add_client(:'ws_b', :'b1');
select gen_random_uuid() as p1 \gset

-- A1 opts in with a photo; A2 opted in without photos; A3 never opted in (all in workspace A).
select tests.act_as(:'a1');
select public.give_progress_photo_consent(:'ws_a') as _ \gset
reset role;
insert into public.progress_photos (id, workspace_id, client_id, angle, taken_at, taken_on, photo_path, thumb_path, photo_bytes, thumb_bytes, consented_at)
  select :'p1', :'ws_a', :'a1', 'front', now(), current_date, :'ws_a' || '/' || :'a1' || '/' || :'p1' || '.webp',
    :'ws_a' || '/' || :'a1' || '/' || :'p1' || '-thumb.webp', 1000, 100, consented_at
  from public.progress_photo_consents where workspace_id = :'ws_a' and client_id = :'a1';
select tests.act_as(:'a2');
select public.give_progress_photo_consent(:'ws_a') as _ \gset
select tests.act_as(:'b1');
select public.give_progress_photo_consent(:'ws_b') as _ \gset
reset role;
select gen_random_uuid() as pb \gset
insert into public.progress_photos (id, workspace_id, client_id, angle, taken_at, taken_on, photo_path, thumb_path, photo_bytes, thumb_bytes, consented_at)
  select :'pb', :'ws_b', :'b1', 'front', now(), current_date, :'ws_b' || '/' || :'b1' || '/' || :'pb' || '.webp',
    :'ws_b' || '/' || :'b1' || '/' || :'pb' || '-thumb.webp', 1000, 100, consented_at
  from public.progress_photo_consents where workspace_id = :'ws_b' and client_id = :'b1';

update public.app_config set billing_enforced = true, billing_lock_min_build = 25, ios_min_build = 25;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a1'), (:'ws_a', :'a2'), (:'ws_a', :'a3');

select tests.act_as(:'a1');
select is(public.has_progress_photos(:'ws_a'), true, 'a paused client with consent and photos gets true');
select is(public.has_progress_photos(:'ws_b'), false, 'not across workspaces or clients (B1 has photos in B, A1 asks about B)');
select tests.act_as(:'a2');
select is(public.has_progress_photos(:'ws_a'), true, 'a paused client with consent only gets true');
select tests.act_as(:'a3');
select is(public.has_progress_photos(:'ws_a'), false, 'a paused client with nothing gets false (not another client''s data)');
select tests.act_as(:'coach_a');
select is(public.has_progress_photos(:'ws_a'), false, 'a coach gets false: own rows only');
select tests.act_as_anon();
select throws_ok($$select public.has_progress_photos(gen_random_uuid())$$, '42501', null, 'anon is denied');
reset role;
select ok(not has_function_privilege('anon', 'public.has_progress_photos(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.has_progress_photos(uuid)', 'execute'), 'execute: authenticated only');
select ok((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p
  where p.oid = 'public.has_progress_photos(uuid)'::regprocedure), 'security definer with an empty search_path');

-- After opting out (allowed while paused) it is false again.
select tests.act_as(:'a1');
select count(*)::int as _ from public.revoke_progress_photo_consent(:'ws_a') \gset
select is(public.has_progress_photos(:'ws_a'), false, 'false again after turning off');

select * from finish();
rollback;
