begin;
select plan(98);

-- Progress photos (spec: moved into Version 1 by the product owner, 2026-12-14). Opt-in, revocable, private:
-- only the client and that client's coach (with two-step) read them; clients write only their own, through the RPCs.

-- 'ok', or '<sqlstate>:<hint>' of the error the statement raised (run as the current role).
create function tests.pp_err(p_sql text) returns text language plpgsql as $$
declare
  v_state text;
  v_hint text;
begin
  execute p_sql;
  return 'ok';
exception when others then
  get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  return v_state || ':' || coalesce(v_hint, '');
end;
$$;
-- add_progress_photo as the current role: 'ok' or '<sqlstate>:<hint>'.
create function tests.pp_add(p_ws uuid, p_id uuid, p_angle text, p_on date default current_date, p_ext text default 'webp')
returns text language sql as $$
  select tests.pp_err(format('select public.add_progress_photo(%L, %L, %L, %L::timestamptz, %L, %L)',
    p_ws, p_id, p_angle, p_on::timestamptz + interval '12 hours', p_on, p_ext));
$$;
-- Upload one file into progress-photos as the current role: 'ok' or '<sqlstate>:<hint>'.
create function tests.pp_put(p_name text, p_size bigint default 300000) returns text language sql as $$
  select tests.pp_err(format($q$insert into storage.objects (bucket_id, name, metadata)
    values ('progress-photos', %L, jsonb_build_object('size', %s))$q$, p_name, p_size));
$$;
-- Rows the current role can see: photos (all workspaces) and files in the bucket.
create function tests.pp_rows() returns int language sql as $$ select count(*)::int from public.progress_photos $$;
create function tests.pp_files() returns int language sql as $$
  select count(*)::int from storage.objects where bucket_id = 'progress-photos' $$;
grant execute on function tests.pp_err(text), tests.pp_add(uuid, uuid, text, date, text), tests.pp_put(text, bigint),
  tests.pp_rows(), tests.pp_files() to anon, authenticated;

-- Fixtures (as postgres)
select tests.create_user('pp-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('pp-staff-a@t.local', 'Staff A') as staff_a \gset
select tests.create_user('pp-a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('pp-a2@t.local', 'Client A2') as a2 \gset
select tests.create_user('pp-a3@t.local', 'Client A3') as a3 \gset
select tests.create_user('pp-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('pp-b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('PP Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('PP Workspace B', :'coach_b') as ws_b \gset
insert into public.workspace_members (workspace_id, user_id, role) values (:'ws_a', :'staff_a', 'staff');
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_a', :'a2');
select tests.add_client(:'ws_a', :'a3');
select tests.add_client(:'ws_b', :'b1');
select gen_random_uuid() as p1 \gset
select gen_random_uuid() as p2 \gset
select gen_random_uuid() as p3 \gset
select gen_random_uuid() as pb \gset
select :'ws_a' || '/' || :'a1' || '/' as a1dir, :'ws_a' || '/' || :'a2' || '/' as a2dir \gset

-- ---------- Structure ----------
select ok((select c.relrowsecurity from pg_class c where c.oid = 'public.progress_photos'::regclass)
  and (select c.relrowsecurity from pg_class c where c.oid = 'public.progress_photo_consents'::regclass),
  'RLS is enabled on photos and consents');
select ok(not has_table_privilege('anon', 'public.progress_photos', 'select')
  and not has_table_privilege('anon', 'public.progress_photo_consents', 'select'), 'anon cannot read photos or consents');
select ok(not has_table_privilege('authenticated', 'public.progress_photos', 'insert')
  and not has_table_privilege('authenticated', 'public.progress_photos', 'update')
  and not has_table_privilege('authenticated', 'public.progress_photos', 'delete')
  and not has_table_privilege('authenticated', 'public.progress_photo_consents', 'insert')
  and not has_table_privilege('authenticated', 'public.progress_photo_consents', 'update')
  and not has_table_privilege('authenticated', 'public.progress_photo_consents', 'delete'),
  'signed-in users write only through the functions');
select is((select array[public::text, file_size_limit::text, allowed_mime_types::text] from storage.buckets
  where id = 'progress-photos'), array['false', '1048576', '{image/webp,image/jpeg}'],
  'the bucket is private, 1 MB a file, WebP or JPEG only');
select ok((select bool_and(p.prosecdef and p.proconfig = array['search_path=""']) from pg_proc p
  where p.oid in ('public.give_progress_photo_consent(uuid)'::regprocedure,
    'public.revoke_progress_photo_consent(uuid)'::regprocedure,
    'public.add_progress_photo(uuid, uuid, text, timestamptz, date, text)'::regprocedure,
    'public.delete_progress_photo(uuid)'::regprocedure,
    'public.can_upload_progress_photo(text)'::regprocedure,
    'public.can_delete_progress_photo_file(text)'::regprocedure)),
  'every function is security definer with search_path pinned to empty');
select ok(not has_function_privilege('anon', 'public.give_progress_photo_consent(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.revoke_progress_photo_consent(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.add_progress_photo(uuid, uuid, text, timestamptz, date, text)', 'execute')
  and not has_function_privilege('anon', 'public.delete_progress_photo(uuid)', 'execute'),
  'anon cannot call any of the functions');
select is((select count(*)::int from information_schema.view_table_usage
  where table_schema = 'public' and table_name in ('progress_photos', 'progress_photo_consents')), 0,
  'no view (community, analytics, admin) reads progress photos');
select is((select count(*)::int from pg_publication_tables
  where tablename in ('progress_photos', 'progress_photo_consents')), 0, 'progress photos are not in Realtime');

-- ---------- Consent first ----------
select tests.act_as(:'a1');
select is(tests.pp_put(:'a1dir' || :'p1' || '.webp'), '42501:', 'no upload before the client opts in');
select is(tests.pp_add(:'ws_a', :'p1', 'front'), '42501:no_consent', 'no photo before the client opts in');
select is(tests.pp_err(format('select public.give_progress_photo_consent(%L)', :'ws_a')), 'ok', 'A1 opts in');
select is(tests.pp_err(format('select public.give_progress_photo_consent(%L)', :'ws_a')), 'ok',
  'opting in again is harmless');
select is(tests.pp_err(format('select public.give_progress_photo_consent(%L)', :'ws_b')), '42501:',
  'A1 cannot opt in for a workspace they are not a client of');
reset role;
select is((select count(*)::int from public.progress_photo_consents), 1, 'one consent row');
select tests.act_as(:'coach_a');
select is(tests.pp_err(format('select public.give_progress_photo_consent(%L)', :'ws_a')), '42501:',
  'a coach cannot opt in (only a client consents for themselves)');

-- ---------- Upload and add ----------
select tests.act_as(:'a1');
select is(tests.pp_put(:'a1dir' || :'p1' || '.webp'), 'ok', 'A1 uploads the full photo');
select is(tests.pp_put(:'a1dir' || :'p1' || '-thumb.webp', 20000), 'ok', 'A1 uploads the thumbnail');
select is(tests.pp_put(:'a1dir' || :'p1' || '.png'), '42501:', 'only .webp or .jpg names');
select is(tests.pp_put(:'a2dir' || :'p1' || '.webp'), '42501:', 'A1 cannot upload into A2''s folder');
select is(tests.pp_put(:'ws_b' || '/' || :'a1' || '/' || :'p1' || '.webp'), '42501:',
  'A1 cannot upload into another workspace');
select is(tests.pp_put('junk/x.webp'), '42501:', 'a malformed name is refused');
select is(tests.pp_add(:'ws_a', :'p1', 'top'), '22023:bad_angle', 'angle is front, side or back');
select is(tests.pp_add(:'ws_a', :'p1', 'front', current_date, 'png'), '22023:bad_ext', 'extension is webp or jpg');
select is(tests.pp_err(format('select public.add_progress_photo(%L, %L, %L, %L::timestamptz, %L, %L)',
  :'ws_a', :'p1', 'front', now() + interval '3 days', current_date + 3, 'webp')), '22023:bad_date', 'no future photos');
select is(tests.pp_add(:'ws_a', :'p2', 'front'), '22023:no_file', 'the files must be uploaded first');
select is(tests.pp_add(:'ws_a', :'p1', 'front'), 'ok', 'A1 adds the front photo');
select is((select array[angle, taken_on::text, photo_path, thumb_path, photo_bytes::text, thumb_bytes::text,
  (consented_at = (select c.consented_at from public.progress_photo_consents c where c.client_id = :'a1'))::text]
  from public.progress_photos where id = :'p1'),
  array['front', current_date::text, :'a1dir' || :'p1' || '.webp', :'a1dir' || :'p1' || '-thumb.webp',
    '300000', '20000', 'true'],
  'the row stores angle, day, both paths, sizes from storage and the consent time');
select is(tests.pp_add(:'ws_a', :'p1', 'side'), '23505:', 'a photo id is used once');
-- A second front photo the same day is refused (one per angle per checkpoint)
select tests.pp_put(:'a1dir' || :'p2' || '.webp') as _ \gset
select tests.pp_put(:'a1dir' || :'p2' || '-thumb.webp', 20000) as _ \gset
select is(tests.pp_add(:'ws_a', :'p2', 'front'), '23505:angle_taken', 'one photo per angle per checkpoint');
-- Size limits are read from storage, not trusted from the phone
select tests.pp_put(:'a1dir' || :'p3' || '.webp', 1048577) as _ \gset
select tests.pp_put(:'a1dir' || :'p3' || '-thumb.webp', 20000) as _ \gset
select is(tests.pp_add(:'ws_a', :'p3', 'back'), '22023:too_big', 'a full photo over 1 MB is refused');
reset role;
update storage.objects set metadata = jsonb_build_object('size', 300000)
  where bucket_id = 'progress-photos' and name = :'a1dir' || :'p3' || '.webp';
update storage.objects set metadata = jsonb_build_object('size', 200000)
  where bucket_id = 'progress-photos' and name = :'a1dir' || :'p3' || '-thumb.webp';
select tests.act_as(:'a1');
select is(tests.pp_add(:'ws_a', :'p3', 'back'), '22023:too_big', 'a thumbnail over 150 KB is refused');
select is(tests.pp_add(:'ws_a', :'p2', 'side'), 'ok', 'A1 adds the side photo');

-- ---------- Who reads ----------
select is(tests.pp_rows(), 2, 'A1 sees their photos');
select is(tests.pp_files(), 6, 'A1 sees the files in their folder');
select tests.act_as(:'coach_a');
select is(tests.pp_rows(), 2, 'A1''s coach sees the photos');
select is(tests.pp_files(), 4, 'the coach sees only files that belong to a photo (not stray uploads)');
select is((select count(*)::int from public.progress_photo_consents), 1, 'the coach sees who opted in');
select tests.act_as(:'staff_a');
select is(tests.pp_rows(), 2, 'staff of the workspace sees the photos');
select tests.act_as_session(:'coach_a', gen_random_uuid());
select is(tests.pp_rows(), 0, 'a coach session without two-step sees no photos');
select is(tests.pp_files(), 0, 'a coach session without two-step sees no files');
select is((select count(*)::int from public.progress_photo_consents), 0, 'or consents');
select tests.act_as(:'a2');
select is(tests.pp_rows(), 0, 'another client of the same coach sees nothing');
select is(tests.pp_files(), 0, 'or any file');
select is((select count(*)::int from public.progress_photo_consents), 0, 'or A1''s consent');
select tests.act_as(:'coach_b');
select is(tests.pp_rows(), 0, 'another workspace''s coach sees nothing');
select is(tests.pp_files(), 0, 'or any file');
select tests.act_as(:'b1');
select is(tests.pp_rows(), 0, 'a client of another workspace sees nothing');
select is(tests.pp_files(), 0, 'or any file');
select tests.act_as_anon();
select is(tests.pp_err('select count(*) from public.progress_photos'), '42501:', 'anon cannot query photos');
select is(tests.pp_files(), 0, 'anon sees no files');
select is(tests.pp_put(:'a1dir' || gen_random_uuid() || '.webp'), '42501:', 'anon cannot upload');

-- ---------- Direct writes refused ----------
select tests.act_as(:'a1');
select is(tests.pp_err(format('delete from public.progress_photos where id = %L', :'p1')), '42501:',
  'the client cannot delete rows directly');
select is(tests.pp_err(format('update public.progress_photos set angle = %L where id = %L', 'back', :'p1')), '42501:',
  'or update them');
select is(tests.pp_err(format($$update storage.objects set name = name where bucket_id = 'progress-photos'$$)), 'ok',
  'updating files is a no-op (no update policy)');
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'progress-photos'
  and name = :'a1dir' || :'p1' || '.webp'), 1, 'the file is unchanged');

-- ---------- Coach and other clients cannot write ----------
select tests.act_as(:'coach_a');
select is(tests.pp_add(:'ws_a', :'p3', 'back'), '42501:', 'the coach cannot add a photo for a client');
select is(tests.pp_err(format('select public.delete_progress_photo(%L)', :'p1')), '42501:',
  'the coach cannot delete a client''s photo');
select is(tests.pp_err(format($$delete from storage.objects where bucket_id = 'progress-photos' and name = %L$$,
  :'a1dir' || :'p3' || '.webp')), 'ok', 'a coach storage delete runs');
select is(tests.pp_err(format('select public.revoke_progress_photo_consent(%L)', :'ws_a')), '42501:',
  'the coach cannot revoke for the client');
select tests.act_as(:'a2');
select is(tests.pp_err(format('select public.delete_progress_photo(%L)', :'p1')), '42501:',
  'another client cannot delete A1''s photo');
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'progress-photos' and name like :'a1dir' || '%'), 6,
  'no file of A1 was deleted by the coach');

-- ---------- Checkpoint cap: 24 days x 3 angles ----------
insert into public.progress_photos (id, workspace_id, client_id, angle, taken_at, taken_on, photo_path, thumb_path,
  photo_bytes, thumb_bytes, consented_at)
select g.id, :'ws_a', :'a1', 'front', (current_date - g.d)::timestamptz + interval '12 hours', current_date - g.d,
  :'a1dir' || g.id || '.webp', :'a1dir' || g.id || '-thumb.webp', 1, 1, now()
from (select d, gen_random_uuid() as id from generate_series(1, 22) d) g;
select tests.act_as(:'a1');
select tests.pp_put(:'a1dir' || :'pb' || '.webp') as _ \gset
select tests.pp_put(:'a1dir' || :'pb' || '-thumb.webp', 20000) as _ \gset
select is(tests.pp_add(:'ws_a', :'pb', 'front', current_date - 30), 'ok', 'a 24th checkpoint day is allowed');
select gen_random_uuid() as pc \gset
select tests.pp_put(:'a1dir' || :'pc' || '.webp') as _ \gset
select tests.pp_put(:'a1dir' || :'pc' || '-thumb.webp', 20000) as _ \gset
select is(tests.pp_add(:'ws_a', :'pc', 'front', current_date - 31), '54000:photo_cap',
  'a 25th checkpoint day is refused (delete an old one first)');
select is(tests.pp_add(:'ws_a', :'pc', 'back', current_date - 30), 'ok', 'another angle on an existing checkpoint is fine');
reset role;
select is((select count(*)::int from public.progress_photos where client_id = :'a1'), 26, '26 photos over 24 checkpoints');
delete from public.progress_photos where client_id = :'a1' and taken_on < current_date and taken_on > current_date - 30;
select is((select count(*)::int from public.progress_photos where client_id = :'a1'), 4, 'seeded photos cleared');

-- ---------- Paused client (billing lock on): locked out, PT429 on writes ----------
update public.app_config set billing_enforced = true, billing_lock_min_build = 25, ios_min_build = 25;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a1');
select tests.act_as(:'a1');
select is(tests.pp_rows(), 0, 'a paused client reads no photos');
select is(tests.pp_files(), 2, 'only their 2 stray files no photo uses (so they can still remove them), none in use');
select is(tests.pp_put(:'a1dir' || gen_random_uuid() || '.webp'), 'PT429:client_paused', 'a paused client cannot upload');
select is(tests.pp_add(:'ws_a', :'p3', 'back'), 'PT429:client_paused', 'or add a photo');
select is(tests.pp_err(format('select public.give_progress_photo_consent(%L)', :'ws_a')), 'PT429:client_paused',
  'or opt in');
select tests.act_as(:'coach_a');
select is(tests.pp_rows(), 4, 'the coach still sees a paused client''s photos (like the rest of their record)');
reset role;
delete from public.paused_clients where workspace_id = :'ws_a' and user_id = :'a1';
update public.app_config set billing_enforced = false, billing_lock_min_build = null;

-- ---------- Delete one photo ----------
select tests.act_as(:'a1');
select is(tests.pp_err(format($$delete from storage.objects where bucket_id = 'progress-photos' and name = %L$$,
  :'a1dir' || :'p1' || '.webp')), 'ok', 'a storage delete of a file still in use runs');
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'progress-photos' and name = :'a1dir' || :'p1' || '.webp'),
  1, '...but removes nothing: a file is deleted only after its photo row');
select tests.act_as(:'a1');
select is((select array_agg(x order by x) from public.delete_progress_photo(:'p1') x),
  array[:'a1dir' || :'p1' || '-thumb.webp', :'a1dir' || :'p1' || '.webp'], 'delete returns both files to remove');
select is(tests.pp_err(format($$delete from storage.objects where bucket_id = 'progress-photos' and name in (%L, %L)$$,
  :'a1dir' || :'p1' || '.webp', :'a1dir' || :'p1' || '-thumb.webp')), 'ok', 'A1 removes the files');
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'progress-photos' and name like :'a1dir' || :'p1' || '%'),
  0, 'both files are gone');
select is((select count(*)::int from public.progress_photos where id = :'p1'), 0, 'the row is gone');

-- ---------- Revoke consent: every photo goes ----------
select tests.act_as(:'a1');
select is((select count(*)::int from public.revoke_progress_photo_consent(:'ws_a')), 6,
  'revoking returns the files of every remaining photo');
select is(tests.pp_rows(), 0, 'no photos are left');
select is((select count(*)::int from public.progress_photo_consents), 0, 'the consent is gone');
select is(tests.pp_put(:'a1dir' || gen_random_uuid() || '.webp'), '42501:', 'no uploads after revoking');
select is(tests.pp_err(format('select public.revoke_progress_photo_consent(%L)', :'ws_a')), 'ok',
  'revoking again is harmless');

-- ---------- Removed client: rows go with the membership ----------
select tests.act_as(:'a2');
select public.give_progress_photo_consent(:'ws_a');
select tests.pp_put(:'a2dir' || :'p3' || '.webp') as _ \gset
select tests.pp_put(:'a2dir' || :'p3' || '-thumb.webp', 20000) as _ \gset
select is(tests.pp_add(:'ws_a', :'p3', 'front'), 'ok', 'A2 adds a photo');
reset role;
delete from public.workspace_members where workspace_id = :'ws_a' and user_id = :'a2';
select is((select count(*)::int from public.progress_photos where client_id = :'a2')
  + (select count(*)::int from public.progress_photo_consents where client_id = :'a2'), 0,
  'removing a client erases their consent and photo rows');
select tests.act_as(:'coach_a');
select is(tests.pp_files(), 0, 'the coach can no longer read the removed client''s files');

-- ---------- A paused client can still opt out and remove their files ----------
select tests.act_as(:'a3');
select public.give_progress_photo_consent(:'ws_a') as _ \gset
select gen_random_uuid() as p4 \gset
select :'ws_a' || '/' || :'a3' || '/' as a3dir \gset
select tests.pp_put(:'a3dir' || :'p4' || '.webp') as _ \gset
select tests.pp_put(:'a3dir' || :'p4' || '-thumb.webp', 20000) as _ \gset
select is(tests.pp_add(:'ws_a', :'p4', 'front'), 'ok', 'A3 adds a photo');
reset role;
update public.app_config set billing_enforced = true, billing_lock_min_build = 25, ios_min_build = 25;
insert into public.paused_clients (workspace_id, user_id) values (:'ws_a', :'a3');
select tests.act_as(:'a3');
select is(tests.pp_files(), 0, 'paused A3 cannot read files still in use');
select is((select count(*)::int from public.revoke_progress_photo_consent(:'ws_a')), 2, 'paused A3 opts out');
select is(tests.pp_err(format($$delete from storage.objects where bucket_id = 'progress-photos' and name in (%L, %L)$$,
  :'a3dir' || :'p4' || '.webp', :'a3dir' || :'p4' || '-thumb.webp')), 'ok', 'paused A3 removes the files');
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'progress-photos' and name like :'a3dir' || '%'), 0,
  'paused A3''s files are gone');
delete from public.paused_clients where workspace_id = :'ws_a' and user_id = :'a3';
update public.app_config set billing_enforced = false, billing_lock_min_build = null;

-- ---------- Folder limit: 160 files per client ----------
select tests.act_as(:'b1');
select public.give_progress_photo_consent(:'ws_b') as _ \gset
reset role;
select :'ws_b' || '/' || :'b1' || '/' as b1dir \gset
insert into storage.objects (bucket_id, name, owner_id, metadata)
select 'progress-photos', :'b1dir' || gen_random_uuid() || '.webp', :'b1', '{"size": 1}'::jsonb
from generate_series(1, 159);
select tests.act_as(:'b1');
select is(tests.pp_put(:'b1dir' || gen_random_uuid() || '.webp'), 'ok', 'the 160th file is accepted');
select is(tests.pp_put(:'b1dir' || gen_random_uuid() || '.webp'), '54000:too_many_files', 'the 161st file is refused');
select tests.act_as(:'coach_b');
select is(tests.pp_files(), 0, 'B''s coach sees none of the stray uploads');
select tests.act_as(:'b1');
select is(tests.pp_err(format($$delete from storage.objects where bucket_id = 'progress-photos' and name in (
  select name from storage.objects where bucket_id = 'progress-photos' and name like %L limit 10)$$, :'b1dir' || '%')), 'ok',
  'B1 removes some stray files');
select is(tests.pp_put(:'b1dir' || gen_random_uuid() || '.webp'), 'ok', 'then uploads again');

-- ---------- Account deletion lists the files ----------
reset role;
select ok(exists (select 1 from public.storage_objects_for_user(:'a2') f
  where f.bucket_id = 'progress-photos' and f.name = :'a2dir' || :'p3' || '.webp'),
  'storage_objects_for_user lists the client''s progress photos for the delete-account function');
select ok(exists (select 1 from public.admin_coach_delete_files(:'ws_a') f
  where f.bucket_id = 'progress-photos' and f.name = :'a2dir' || :'p3' || '-thumb.webp'),
  'admin_coach_delete_files lists the workspace''s progress photos');

select * from finish();
rollback;
