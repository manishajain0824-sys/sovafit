begin;
select plan(48);

-- Clients' own injuries & limitations (migration 20261124002000_client_flags_client_access.sql): a client reads their
-- flags without the coach's note, adds their own, and changes, heals or deletes only those. Coach rights unchanged.

-- Fixtures (as postgres): workspace A (coach Lena) with clients Vera and Otto, workspace B (coach Marco) with Bea.
select tests.create_user('cfa-coach-a@t.local', 'Lena Coach') as coach_a \gset
select tests.create_user('cfa-vera@t.local', 'Vera Client') as vera \gset
select tests.create_user('cfa-otto@t.local', 'Otto Client') as otto \gset
select tests.create_user('cfa-coach-b@t.local', 'Marco Coach') as coach_b \gset
select tests.create_user('cfa-bea@t.local', 'Bea Client') as bea \gset
select tests.create_workspace('CFA Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('CFA Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'vera');
select tests.add_client(:'ws_a', :'otto');
select tests.add_client(:'ws_b', :'bea');

-- ---------- Structure ----------
select ok((select bool_and(p.prosecdef) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('my_client_flags', 'save_my_client_flag', 'set_my_client_flag_healed', 'delete_my_client_flag')),
  'the four client functions are security definer');
select ok(not has_function_privilege('anon', 'public.my_client_flags(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.save_my_client_flag(uuid, text, text, text, date, text, uuid)', 'execute')
  and not has_function_privilege('anon', 'public.set_my_client_flag_healed(uuid, boolean, date)', 'execute')
  and not has_function_privilege('anon', 'public.delete_my_client_flag(uuid)', 'execute'),
  'anon cannot call them');
select ok(not ('note' = any ((select proargnames from pg_proc where oid = 'public.my_client_flags(uuid)'::regprocedure)::text[])),
  'the client read has no coach note column at all');
select ok(not has_column_privilege('authenticated', 'public.client_flags', 'client_note', 'insert')
  and not has_column_privilege('authenticated', 'public.client_flags', 'client_note', 'update')
  and not has_column_privilege('authenticated', 'public.client_flags', 'client_change', 'update')
  and not has_column_privilege('authenticated', 'public.client_flags', 'client_changed_at', 'update')
  and has_column_privilege('authenticated', 'public.client_flags', 'coach_seen_at', 'update'),
  'only the functions write the client''s note and change; the coach may mark seen');

-- ---------- The coach's flags, with a private note ----------
select tests.act_as(:'coach_a');
insert into public.client_flags (workspace_id, client_id, region, side, type, since, note)
  values (:'ws_a', :'vera', 'lower_back', 'centre', 'limitation', '2026-10-01', 'Coach secret: disc history');
insert into public.client_flags (workspace_id, client_id, region, side, type, since, note)
  values (:'ws_a', :'vera', null, 'centre', 'limitation', '2026-09-01', 'Old free-text note');
reset role;
select id as coach_flag from public.client_flags where client_id = :'vera' and region = 'lower_back' \gset

-- ---------- The client reads their own, never the coach's note ----------
select tests.act_as(:'vera');
select is((select count(*)::int from public.client_flags), 0, 'the client still cannot read the table itself');
select is((select count(*)::int from public.my_client_flags(:'ws_a')), 1, 'the client reads their flag on a body part (not the General note)');
select results_eq(format($$select region, side, type, since, client_note, status, added_by_me, added_by_name from public.my_client_flags(%L)$$, :'ws_a'),
  $$values ('lower_back'::text, 'centre'::text, 'limitation'::text, '2026-10-01'::date, ''::text, 'open'::text, false, 'Lena'::text)$$,
  'they see area, type and since, added by the coach by first name, and none of his note');
select is((select count(*)::int from public.my_client_flags(:'ws_a') f where f::text like '%secret%'), 0, 'the coach''s note text appears nowhere in the row');

-- ---------- The client adds one ----------
select lives_ok(format($$select public.save_my_client_flag(%L, 'knee', 'R', 'pain', '2026-11-20', '  Sharp when I go deep  ')$$, :'ws_a'),
  'the client adds a right knee pain');
reset role;
select id as vera_flag from public.client_flags where client_id = :'vera' and region = 'knee' \gset
select results_eq(format($$select created_by, client_note, note, client_change, coach_seen_at is null from public.client_flags where id = %L$$, :'vera_flag'),
  format($$values (%L::uuid, 'Sharp when I go deep'::text, ''::text, 'added'::text, true)$$, :'vera'),
  'it is theirs, with their trimmed note, no coach note, and unseen by the coach');
select tests.act_as(:'vera');
select results_eq(format($$select added_by_me, added_by_name from public.my_client_flags(%L) where region = 'knee'$$, :'ws_a'),
  $$values (true, null::text)$$, 'and reads as added by them');
select throws_ok(format($$select public.save_my_client_flag(%L, null, 'centre', 'pain', '2026-11-20', '')$$, :'ws_a'),
  '23514', null, 'a client flag needs a body part');
select throws_ok(format($$select public.save_my_client_flag(%L, 'knee', 'R', 'pain', current_date + 3, '')$$, :'ws_a'),
  '23514', null, 'not a future date');
select throws_ok(format($$select public.save_my_client_flag(%L, 'spleen', 'R', 'pain', '2026-11-20', '')$$, :'ws_a'),
  '23514', null, 'the region catalogue still applies');
select throws_ok(format($$select public.save_my_client_flag(%L, 'knee', 'R', 'pain', '2026-11-20', repeat('x', 2001))$$, :'ws_a'),
  '23514', null, 'a note over 2000 characters is refused');
select throws_ok(format($$insert into public.client_flags (workspace_id, client_id, region, side, type) values (%L, %L, 'knee', 'L', 'pain')$$, :'ws_a', :'vera'),
  '42501', null, 'the table itself still refuses a client insert');
select throws_ok(format($$select public.save_my_client_flag(%L, 'knee', 'R', 'pain', '2026-11-20', '')$$, :'ws_b'),
  '42501', null, 'the client cannot add a flag in a workspace where they are not a client');
select is((select count(*)::int from public.my_client_flags(:'ws_b')), 0, 'or read one there');

-- ---------- The client changes, heals and deletes only their own ----------
select lives_ok(format($$select public.save_my_client_flag(%L, 'knee', 'both', 'injury', '2026-11-19', 'Both now', p_flag_id => %L)$$, :'ws_a', :'vera_flag'),
  'the client changes their flag');
reset role;
select is((select client_change from public.client_flags where id = :'vera_flag'), 'added', 'still "added" while the coach hasn''t seen it');
select tests.act_as(:'vera');
select throws_ok(format($$select public.save_my_client_flag(%L, 'knee', 'L', 'pain', '2026-11-19', 'mine now', p_flag_id => %L)$$, :'ws_a', :'coach_flag'),
  '42501', null, 'the client cannot edit a coach-added flag');
select throws_ok(format($$select public.set_my_client_flag_healed(%L, true, current_date)$$, :'coach_flag'),
  '42501', null, 'or heal it');
select is(public.delete_my_client_flag(:'coach_flag'), false, 'or delete it');
update public.client_flags set note = 'hacked', status = 'resolved', resolved_on = current_date;
delete from public.client_flags;
reset role;
select results_eq(format($$select note, status, type from public.client_flags where id = %L$$, :'coach_flag'),
  $$values ('Coach secret: disc history'::text, 'open'::text, 'limitation'::text)$$, 'the coach''s flag is untouched');

-- The coach sees it, then the client changes it again: a fresh "updated".
select tests.act_as(:'coach_a');
select results_eq(format($$select client_note, created_by, client_change from public.client_flags where id = %L$$, :'vera_flag'),
  format($$values ('Both now'::text, %L::uuid, 'added'::text)$$, :'vera'), 'the coach reads the client''s note and who added it');
select lives_ok(format($$update public.client_flags set coach_seen_at = now() where id = %L$$, :'vera_flag'), 'the coach marks it seen');
select throws_ok(format($$update public.client_flags set client_note = 'rewritten' where id = %L$$, :'vera_flag'),
  '42501', null, 'the coach cannot rewrite the client''s words');
reset role;
select tests.act_as(:'vera');
select lives_ok(format($$select public.save_my_client_flag(%L, 'knee', 'R', 'pain', '2026-11-19', 'Right only', p_flag_id => %L)$$, :'ws_a', :'vera_flag'),
  'the client changes it after the coach saw it');
reset role;
select results_eq(format($$select client_change, coach_seen_at is null from public.client_flags where id = %L$$, :'vera_flag'),
  $$values ('updated'::text, true)$$, 'the coach is told again: updated, unseen');

select tests.act_as(:'vera');
select lives_ok(format($$select public.set_my_client_flag_healed(%L, true, current_date)$$, :'vera_flag'), 'the client marks it healed');
select results_eq(format($$select status, resolved_on is not null from public.my_client_flags(%L) where id = %L$$, :'ws_a', :'vera_flag'),
  $$values ('resolved'::text, true)$$, 'it reads as healed');
reset role;
select is((select client_change from public.client_flags where id = :'vera_flag'), 'healed', 'and the coach is told it healed');
select tests.act_as(:'vera');
select throws_ok(format($$select public.set_my_client_flag_healed(%L, true, current_date - 5)$$, :'vera_flag'),
  '23514', null, 'healed is dated today');
select lives_ok(format($$select public.set_my_client_flag_healed(%L, false, null)$$, :'vera_flag'), 'and can be reopened');
reset role;

-- ---------- Other clients, other workspaces ----------
select tests.act_as(:'otto');
select is((select count(*)::int from public.my_client_flags(:'ws_a')), 0, 'another client of the workspace reads none of Vera''s flags');
select throws_ok(format($$select public.save_my_client_flag(%L, 'knee', 'L', 'pain', '2026-11-19', 'x', p_flag_id => %L)$$, :'ws_a', :'vera_flag'),
  '42501', null, 'or edits one');
select is(public.delete_my_client_flag(:'vera_flag'), false, 'or deletes one');
reset role;
select tests.act_as(:'bea');
select is((select count(*)::int from public.my_client_flags(:'ws_a')), 0, 'another workspace''s client reads none');
select throws_ok(format($$select public.save_my_client_flag(%L, 'knee', 'L', 'pain', '2026-11-19', '')$$, :'ws_a'),
  '42501', null, 'and cannot add one there');
reset role;
select tests.act_as(:'coach_b');
select is((select count(*)::int from public.my_client_flags(:'ws_a')), 0, 'another workspace''s coach reads none through the client function');
select is((select count(*)::int from public.client_flags where workspace_id = :'ws_a'), 0, 'or the table');
reset role;
select tests.act_as_anon();
select throws_ok(format($$select * from public.my_client_flags(%L)$$, :'ws_a'), '42501', null, 'anon cannot call the read');
reset role;

-- ---------- Two-step: a password-only coach session stays locked out; the client is unaffected ----------
select tests.act_as_session(:'coach_a', gen_random_uuid());
select is((select count(*)::int from public.client_flags where workspace_id = :'ws_a'), 0, 'a coach session without two-step reads no flags');
reset role;
select tests.act_as(:'vera');
select is((select count(*)::int from public.my_client_flags(:'ws_a')), 2, 'the client still reads theirs');
reset role;

-- ---------- A past client loses access ----------
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'vera';
select tests.act_as(:'vera');
select is((select count(*)::int from public.my_client_flags(:'ws_a')), 0, 'a past client reads nothing');
select throws_ok(format($$select public.save_my_client_flag(%L, 'knee', 'L', 'pain', '2026-11-19', 'x', p_flag_id => %L)$$, :'ws_a', :'vera_flag'),
  '42501', null, 'cannot change their old flag');
select is(public.delete_my_client_flag(:'vera_flag'), false, 'or delete it');
reset role;
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.client_flags where client_id = :'vera'), 3, 'the coach still has the past client''s flags');
reset role;

select * from finish();
rollback;
