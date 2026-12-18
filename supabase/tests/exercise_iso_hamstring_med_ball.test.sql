begin;
select plan(8);

select is(
  (select tracking_type::text || ' ' || equipment || ' ' || array_to_string(primary_muscles, ',') || ' ' ||
          array_to_string(secondary_muscles, ',') || ' ' || per_side || ' ' || default_rows
   from public.exercises where source = 'builtin' and external_id = 'caltracker:isometric-hamstring-hold-on-med-ball'),
  'time medicine ball hamstrings glutes side 1', 'Isometric Hamstring Hold on Med Ball is built in as a one-row timed hold per side');
select is((select count(*)::int from public.exercises
  where external_id = 'caltracker:isometric-hamstring-hold-on-med-ball' and workspace_id is null), 1, 'it is shared (no workspace)');

select tests.create_user('coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_workspace('Workspace A', :'coach_a') as ws_a \gset
select tests.act_as(:'coach_a');
select is((select count(*)::int from public.exercises where name = 'Isometric Hamstring Hold on Med Ball'), 1, 'a coach sees it');
reset role;

-- Hash of every OTHER exercise, taken before the first UPDATE
select md5(string_agg(id::text || image_paths::text, ',' order by id)) as others_before
  from public.exercises where external_id <> 'caltracker:isometric-hamstring-hold-on-med-ball' \gset

-- Pictures: stay empty while the files are missing, set once all 4 exist (migration 20261219500000)
select is((select cardinality(image_paths) from public.exercises
  where external_id = 'caltracker:isometric-hamstring-hold-on-med-ball'), 0, 'no pictures set when the files are not in the bucket');

insert into storage.objects (bucket_id, name) values
  ('exercise-images', 'caltracker/isometric-hamstring-hold-on-med-ball/0.webp'),
  ('exercise-images', 'caltracker/isometric-hamstring-hold-on-med-ball/0-thumb.webp'),
  ('exercise-images', 'caltracker/isometric-hamstring-hold-on-med-ball/1.webp');
update public.exercises e
set image_paths = array['caltracker/isometric-hamstring-hold-on-med-ball/0.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/1.webp']
where e.external_id = 'caltracker:isometric-hamstring-hold-on-med-ball'
  and e.source = 'builtin' and e.workspace_id is null
  and coalesce(cardinality(e.image_paths), 0) = 0
  and (select count(*) from storage.objects o
       where o.bucket_id = 'exercise-images'
         and o.name in ('caltracker/isometric-hamstring-hold-on-med-ball/0.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/0-thumb.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/1.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/1-thumb.webp')) = 4;
select is((select cardinality(image_paths) from public.exercises
  where external_id = 'caltracker:isometric-hamstring-hold-on-med-ball'), 0, 'still empty with only 3 of the 4 files');

insert into storage.objects (bucket_id, name) values
  ('exercise-images', 'caltracker/isometric-hamstring-hold-on-med-ball/1-thumb.webp');
update public.exercises e
set image_paths = array['caltracker/isometric-hamstring-hold-on-med-ball/0.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/1.webp']
where e.external_id = 'caltracker:isometric-hamstring-hold-on-med-ball'
  and e.source = 'builtin' and e.workspace_id is null
  and coalesce(cardinality(e.image_paths), 0) = 0
  and (select count(*) from storage.objects o
       where o.bucket_id = 'exercise-images'
         and o.name in ('caltracker/isometric-hamstring-hold-on-med-ball/0.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/0-thumb.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/1.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/1-thumb.webp')) = 4;
select is((select image_paths from public.exercises
  where external_id = 'caltracker:isometric-hamstring-hold-on-med-ball'),
  array['caltracker/isometric-hamstring-hold-on-med-ball/0.webp','caltracker/isometric-hamstring-hold-on-med-ball/1.webp'],
  'the 2 pictures (not the thumbnails) are set once all 4 files exist');

-- Idempotence: a row that already has other non-empty paths is not overwritten
update public.exercises set image_paths = array['custom/other.webp']
  where external_id = 'caltracker:isometric-hamstring-hold-on-med-ball';
update public.exercises e
set image_paths = array['caltracker/isometric-hamstring-hold-on-med-ball/0.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/1.webp']
where e.external_id = 'caltracker:isometric-hamstring-hold-on-med-ball'
  and e.source = 'builtin' and e.workspace_id is null
  and coalesce(cardinality(e.image_paths), 0) = 0
  and (select count(*) from storage.objects o
       where o.bucket_id = 'exercise-images'
         and o.name in ('caltracker/isometric-hamstring-hold-on-med-ball/0.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/0-thumb.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/1.webp',
                        'caltracker/isometric-hamstring-hold-on-med-ball/1-thumb.webp')) = 4;
select is((select image_paths from public.exercises
  where external_id = 'caltracker:isometric-hamstring-hold-on-med-ball'),
  array['custom/other.webp'], 'a re-run does not overwrite existing non-empty paths');

select is((select md5(string_agg(id::text || image_paths::text, ',' order by id)) from public.exercises
  where external_id <> 'caltracker:isometric-hamstring-hold-on-med-ball'),
  :'others_before', 'no other exercise row was changed');

select * from finish();
rollback;
