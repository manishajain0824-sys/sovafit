-- Migration 20261224030000: nine built-in exercises get our own pictures. The update below is the migration's own
-- statement (scripts/nine-exercise-image-paths.unit.test.ts fails if the two differ).
begin;
select plan(9);

create temp table nine (external_id text primary key, name text, folder text) on commit drop;
insert into nine values
  ('Pullups', 'Pullups', 'pullups'),
  ('Chin-Up', 'Chin-Up', 'chin-up'),
  ('Romanian_Deadlift', 'Romanian Deadlift', 'romanian-deadlift'),
  ('Machine_Bench_Press', 'Machine Bench Press', 'machine-bench-press'),
  ('Dips_-_Chest_Version', 'Dips - Chest Version', 'dips-chest-version'),
  ('Dips_-_Triceps_Version', 'Dips - Triceps Version', 'dips-triceps-version'),
  ('Dumbbell_Lunges', 'Dumbbell Lunges', 'dumbbell-lunges'),
  ('Dumbbell_Squat', 'Dumbbell Squat', 'dumbbell-squat'),
  ('Pushups', 'Pushups', 'pushups');

-- As the import leaves them: the two scraped photos. The library itself is not in the test database on CI.
insert into public.exercises (workspace_id, source, external_id, name, tracking_type, image_paths)
select null, 'builtin', external_id, name, 'weight_reps',
       array['free-exercise-db/' || external_id || '/0.webp', 'free-exercise-db/' || external_id || '/1.webp']
from nine
on conflict (external_id) do update set image_paths = excluded.image_paths;

-- A local database with the library imported may already hold the files.
select set_config('storage.allow_delete_query', 'true', true);
delete from storage.objects o using nine n
where o.bucket_id = 'exercise-images' and starts_with(o.name, 'caltracker/' || n.folder || '/');

create temp table others on commit drop as
select id, image_paths from public.exercises where external_id is null or external_id not in (select external_id from nine);

create function pg_temp.link() returns void language sql as $link$
update public.exercises e
set image_paths = array['caltracker/' || v.folder || '/0.webp', 'caltracker/' || v.folder || '/1.webp']
from (values
  ('Pullups', 'pullups'),
  ('Chin-Up', 'chin-up'),
  ('Romanian_Deadlift', 'romanian-deadlift'),
  ('Machine_Bench_Press', 'machine-bench-press'),
  ('Dips_-_Chest_Version', 'dips-chest-version'),
  ('Dips_-_Triceps_Version', 'dips-triceps-version'),
  ('Dumbbell_Lunges', 'dumbbell-lunges'),
  ('Dumbbell_Squat', 'dumbbell-squat'),
  ('Pushups', 'pushups')
) as v (external_id, folder)
where e.external_id = v.external_id
  and e.source = 'builtin' and e.workspace_id is null
  and not exists (select 1 from unnest(e.image_paths) as p (path)
                  where not starts_with(p.path, 'free-exercise-db/' || v.external_id || '/'))
  and (select count(*) from storage.objects o
       where o.bucket_id = 'exercise-images'
         and o.name in ('caltracker/' || v.folder || '/0.webp', 'caltracker/' || v.folder || '/0-thumb.webp',
                        'caltracker/' || v.folder || '/1.webp', 'caltracker/' || v.folder || '/1-thumb.webp')) = 4;
$link$;

select pg_temp.link();
select is((select count(*)::int from public.exercises e join nine n using (external_id)
  where e.image_paths = array['free-exercise-db/' || n.external_id || '/0.webp', 'free-exercise-db/' || n.external_id || '/1.webp']), 9, 'no files in the bucket: nothing changes');

-- Every file except the last thumbnail of Pushups.
insert into storage.objects (bucket_id, name)
select 'exercise-images', 'caltracker/' || n.folder || '/' || f.file
from nine n cross join (values ('0.webp'), ('0-thumb.webp'), ('1.webp'), ('1-thumb.webp')) as f (file)
where not (n.external_id = 'Pushups' and f.file = '1-thumb.webp');

-- One row with a picture that is not a scraped photo, one with none, one with a single scraped photo.
update public.exercises set image_paths = array['free-exercise-db/Pullups/0.webp', 'custom/other.webp'] where external_id = 'Pullups';
update public.exercises set image_paths = '{}' where external_id = 'Chin-Up';
update public.exercises set image_paths = array['free-exercise-db/Dumbbell_Squat/1.webp'] where external_id = 'Dumbbell_Squat';

select pg_temp.link();
select is((select image_paths from public.exercises where external_id = 'Pushups'),
  array['free-exercise-db/Pushups/0.webp', 'free-exercise-db/Pushups/1.webp'], '3 of the 4 files: that exercise waits');
select is((select image_paths from public.exercises where external_id = 'Pullups'),
  array['free-exercise-db/Pullups/0.webp', 'custom/other.webp'], 'a row with any other picture is left alone');
select is((select image_paths from public.exercises where external_id = 'Chin-Up'),
  array['caltracker/chin-up/0.webp', 'caltracker/chin-up/1.webp'], 'an empty row gets the pictures, not the thumbnails');
select is((select image_paths from public.exercises where external_id = 'Dumbbell_Squat'),
  array['caltracker/dumbbell-squat/0.webp', 'caltracker/dumbbell-squat/1.webp'], 'one scraped photo is replaced too');

insert into storage.objects (bucket_id, name) values ('exercise-images', 'caltracker/pushups/1-thumb.webp');
update public.exercises set image_paths = array['free-exercise-db/Pullups/0.webp', 'free-exercise-db/Pullups/1.webp'] where external_id = 'Pullups';
select pg_temp.link();
select is((select count(*)::int from public.exercises e join nine n using (external_id)
  where e.image_paths = array['caltracker/' || n.folder || '/0.webp', 'caltracker/' || n.folder || '/1.webp']), 9,
  'with all files there, all nine have their own two pictures');

update public.exercises set image_paths = array['caltracker/pushups/1.webp'] where external_id = 'Pushups';
select pg_temp.link();
select is((select image_paths from public.exercises where external_id = 'Pushups'),
  array['caltracker/pushups/1.webp'], 'a re-run does not touch our own pictures');

select is((select count(*)::int from others o join public.exercises e using (id) where e.image_paths is distinct from o.image_paths), 0,
  'no other exercise changed');
select is((select count(*) from public.exercises), (select count(*) from others) + 9, 'no row added or removed');

select * from finish();
rollback;
