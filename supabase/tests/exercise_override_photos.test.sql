-- A coach's own pictures for a built-in exercise (20261124000100_exercise_override_photos.sql): coach-only writes,
-- workspace-only reads (its clients included), other workspaces blocked, two-step enforced, storage policies.
begin;
select plan(43);

select tests.create_user('coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('a1@t.local', 'Client A1') as a1 \gset
select tests.create_user('coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_user('b1@t.local', 'Client B1') as b1 \gset
select tests.create_workspace('Workspace A', :'coach_a') as ws_a \gset
select tests.create_workspace('Workspace B', :'coach_b') as ws_b \gset
select tests.add_client(:'ws_a', :'a1');
select tests.add_client(:'ws_b', :'b1');

select '00000000-0000-0000-0000-0000000000b1'::uuid as bi \gset
insert into public.exercises (id, source, external_id, name, tracking_type)
values (:'bi', 'builtin', 'Test_Pic_Builtin', 'Test Pic Builtin', 'reps');
select tests.create_exercise(:'ws_a', 'A Custom Move') as cx \gset

select gen_random_uuid() as p1 \gset
select gen_random_uuid() as p2 \gset
select :'ws_a' || '/' || :'bi' || '/' || :'p1' || '.webp' as start_path \gset
select :'ws_a' || '/' || :'bi' || '/' || :'p1' || '-thumb.webp' as start_thumb \gset
select :'ws_a' || '/' || :'bi' || '/' || :'p2' || '.jpg' as end_path \gset
select :'ws_a' || '/' || :'bi' || '/' || :'p2' || '-thumb.jpg' as end_thumb \gset

-- ---------- Bucket and privileges ----------
select is((select public from storage.buckets where id = 'exercise-override-photos'), false, 'the bucket is private');
select is((select allowed_mime_types from storage.buckets where id = 'exercise-override-photos'), array['image/webp', 'image/jpeg'],
  'the bucket takes WebP and JPEG only');
select is((select file_size_limit from storage.buckets where id = 'exercise-override-photos'), 5242880::bigint, 'at most 5 MB a file');
select ok(has_column_privilege('authenticated', 'public.exercise_overrides', 'start_photo_path', 'update')
  and has_column_privilege('authenticated', 'public.exercise_overrides', 'end_thumb_path', 'insert'),
  'signed-in users may write the picture columns (policies decide who)');
select ok(not has_table_privilege('anon', 'public.exercise_overrides', 'select'), 'anon reads no overrides');
select ok(exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'exercise_overrides'
  and policyname = 'coach_two_step' and permissive = 'RESTRICTIVE'), 'exercise_overrides keeps the restrictive two-step policy');

-- ---------- Storage: uploads ----------
select tests.act_as(:'coach_a');
select lives_ok(format($$insert into storage.objects (bucket_id, name) values ('exercise-override-photos', %L), ('exercise-override-photos', %L),
  ('exercise-override-photos', %L), ('exercise-override-photos', %L)$$, :'start_path', :'start_thumb', :'end_path', :'end_thumb'),
  'coach A uploads start and end pictures with thumbnails');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('exercise-override-photos', %L)$$,
  :'ws_a' || '/' || :'cx' || '/' || gen_random_uuid() || '.webp'), '42501', null, 'not for a custom exercise');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('exercise-override-photos', %L)$$,
  :'ws_b' || '/' || :'bi' || '/' || gen_random_uuid() || '.webp'), '42501', null, 'coach A cannot upload into workspace B''s folder');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('exercise-override-photos', %L)$$,
  :'ws_a' || '/' || :'bi' || '/x.webp'), '42501', null, 'a malformed name is refused');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('exercise-override-photos', %L)$$,
  :'ws_a' || '/' || :'bi' || '/' || gen_random_uuid() || '.png'), '42501', null, 'only .webp / .jpg names');

select tests.act_as(:'a1');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('exercise-override-photos', %L)$$,
  :'ws_a' || '/' || :'bi' || '/' || gen_random_uuid() || '.webp'), '42501', null, 'a client cannot upload');

-- ---------- The override row ----------
select tests.act_as(:'coach_a');
select lives_ok(format($$insert into public.exercise_overrides (workspace_id, exercise_id, start_photo_path, start_thumb_path,
  end_photo_path, end_thumb_path) values (%L, %L, %L, %L, %L, %L)$$, :'ws_a', :'bi', :'start_path', :'start_thumb', :'end_path', :'end_thumb'),
  'coach A saves both pictures on the override');
select throws_ok(format($$update public.exercise_overrides set start_thumb_path = null where exercise_id = %L$$, :'bi'),
  '23514', null, 'a picture always has its thumbnail');
select throws_ok(format($$update public.exercise_overrides set start_photo_path = null, start_thumb_path = null where exercise_id = %L$$, :'bi'),
  '23514', null, 'an end picture needs a start picture');
select throws_ok(format($$update public.exercise_overrides set start_thumb_path = %L where exercise_id = %L$$, :'end_thumb', :'bi'),
  '23514', null, 'the thumbnail must belong to its picture');
select throws_ok(format($$update public.exercise_overrides set start_photo_path = %L, start_thumb_path = %L where exercise_id = %L$$,
  :'ws_b' || '/' || :'bi' || '/' || :'p1' || '.webp', :'ws_b' || '/' || :'bi' || '/' || :'p1' || '-thumb.webp', :'bi'),
  '23514', null, 'a path from another workspace''s folder is refused');
select throws_ok(format($$insert into public.exercise_overrides (workspace_id, exercise_id, start_photo_path, start_thumb_path)
  values (%L, %L, %L, %L)$$, :'ws_a', :'cx', :'ws_a' || '/' || :'cx' || '/' || :'p1' || '.webp', :'ws_a' || '/' || :'cx' || '/' || :'p1' || '-thumb.webp'),
  '23514', null, 'pictures go on built-in exercises only');
select lives_ok(format($$insert into public.exercise_overrides (workspace_id, exercise_id, coach_notes) values (%L, %L, 'note')$$, :'ws_a', :'cx'),
  'coach A keeps notes on a custom exercise''s override');
select throws_ok(format($$update public.exercise_overrides set start_photo_path = %L, start_thumb_path = %L where exercise_id = %L$$,
  :'ws_a' || '/' || :'cx' || '/' || :'p1' || '.webp', :'ws_a' || '/' || :'cx' || '/' || :'p1' || '-thumb.webp', :'cx'),
  '23514', null, 'pictures cannot be added to a custom exercise''s override by update either');
select throws_ok(format($$insert into public.exercise_overrides (workspace_id, exercise_id, start_photo_path, start_thumb_path)
  values (%L, %L, %L, %L)$$, :'ws_b', :'bi', :'ws_b' || '/' || :'bi' || '/' || :'p1' || '.webp', :'ws_b' || '/' || :'bi' || '/' || :'p1' || '-thumb.webp'),
  '42501', null, 'coach A cannot write workspace B''s override');

-- ---------- Reads ----------
select tests.act_as(:'a1');
select is((select start_photo_path from public.exercise_overrides where exercise_id = :'bi'), :'start_path', 'client A1 reads the picture paths');
select is((select count(*)::int from storage.objects where bucket_id = 'exercise-override-photos'), 4, 'client A1 reads the files (signed links)');
update public.exercise_overrides set start_photo_path = null, start_thumb_path = null, end_photo_path = null, end_thumb_path = null;
delete from storage.objects where bucket_id = 'exercise-override-photos';

select tests.act_as(:'coach_b');
select is((select count(*)::int from public.exercise_overrides where workspace_id = :'ws_a'), 0, 'coach B cannot read A''s override');
select is((select count(*)::int from storage.objects where bucket_id = 'exercise-override-photos'), 0, 'coach B cannot read A''s files');
update public.exercise_overrides set start_photo_path = null, start_thumb_path = null, end_photo_path = null, end_thumb_path = null;
delete from public.exercise_overrides;
delete from storage.objects where bucket_id = 'exercise-override-photos';
select ok(not public.can_access_exercise_override_photo(:'start_path', 'read'), 'coach B: no read on A''s path');

select tests.act_as(:'b1');
select is((select count(*)::int from public.exercise_overrides), 0, 'client B1 cannot read A''s override');
select is((select count(*)::int from storage.objects where bucket_id = 'exercise-override-photos'), 0, 'client B1 cannot read A''s files');

reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'exercise-override-photos'), 4, 'nobody else deleted A''s files');
select is((select start_photo_path from public.exercise_overrides where workspace_id = :'ws_a' and exercise_id = :'bi'), :'start_path',
  'nobody else cleared A''s pictures');

-- ---------- Two-step: a password-only coach session ----------
select gen_random_uuid() as s1 \gset
select tests.act_as_session(:'coach_a', :'s1', 'aal1');
select is((select count(*)::int from public.exercise_overrides where workspace_id = :'ws_a'), 0, 'aal1 coach: no override rows');
select is((select count(*)::int from storage.objects where bucket_id = 'exercise-override-photos'), 0, 'aal1 coach: no files');
select throws_ok(format($$insert into storage.objects (bucket_id, name) values ('exercise-override-photos', %L)$$,
  :'ws_a' || '/' || :'bi' || '/' || gen_random_uuid() || '.webp'), '42501', null, 'aal1 coach: cannot upload');
update public.exercise_overrides set start_photo_path = null, start_thumb_path = null, end_photo_path = null, end_thumb_path = null;
delete from storage.objects where bucket_id = 'exercise-override-photos';
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'exercise-override-photos'), 4, 'aal1 coach: deleted nothing');
select isnt((select start_photo_path from public.exercise_overrides where exercise_id = :'bi'), null, 'aal1 coach: cleared nothing');

-- ---------- "Use default pictures": the coach clears and deletes ----------
select tests.act_as(:'coach_a');
select lives_ok(format($$update public.exercise_overrides set start_photo_path = null, start_thumb_path = null, end_photo_path = null,
  end_thumb_path = null where workspace_id = %L and exercise_id = %L$$, :'ws_a', :'bi'), 'coach A goes back to the default pictures');
select ok(public.can_access_exercise_override_photo(:'start_path', 'delete'), 'coach A may delete A''s files');
delete from storage.objects where bucket_id = 'exercise-override-photos';
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'exercise-override-photos'), 0, 'coach A deleted the files');

-- A client cannot delete files
insert into storage.objects (bucket_id, name) values ('exercise-override-photos', :'start_path');
select tests.act_as(:'a1');
select ok(not public.can_access_exercise_override_photo(:'start_path', 'delete'), 'client A1: no delete');
delete from storage.objects where bucket_id = 'exercise-override-photos';
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'exercise-override-photos'), 1, 'client A1 deleted nothing');

-- A removed client loses access
select tests.act_as(:'coach_a');
select lives_ok(format('select public.remove_client(%L, %L)', :'ws_a', :'a1'), 'coach A removes A1');
select tests.act_as(:'a1');
select is((select count(*)::int from storage.objects where bucket_id = 'exercise-override-photos'), 0, 'a past client reads no files');

-- Workspace deletion lists the files
reset role;
set local role service_role;
select ok(exists (select 1 from public.admin_coach_delete_files(:'ws_a') f
  where f.bucket_id = 'exercise-override-photos' and f.name = :'start_path'), 'deleting the workspace removes its pictures');
reset role;

select * from finish();
rollback;
