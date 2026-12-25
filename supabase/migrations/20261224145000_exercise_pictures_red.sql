-- New red-muscle pictures for built-in exercises (plan ~/sovafit-ops/plans/exercise-pictures-red-muscle.md).
-- Data and private bookkeeping only: no public table, policy or app-facing function changes.
--
-- Deploy order: the files (caltracker/red/<folder>/<version>/{0,1}.webp + -thumb.webp, made by scripts/exercise-pictures-red.ts)
-- go into the exercise-images bucket BEFORE this migration. A migration runs once, so a row whose files are not there yet
-- is NOT lost: it is recorded in private.exercise_image_skips with the reason, and the same wave is re-run later with
--   select * from private.apply_exercise_image_wave('wave-1');     -- uses the rows stored by the first call
-- (run as the database owner; nobody else can execute it). Going back, for one wave:
--   select * from private.undo_exercise_image_wave('wave-1');
-- The new paths sit beside the old files; nothing is overwritten or deleted. The apps show every path under
-- caltracker/ (packages/shared own-images.ts), so no app update is needed.
--
-- GATE (security review 24 Dec): this migration may be deployed ONLY after
--   pnpm --filter @caltracker/scripts exec tsx exercise-pictures-red-upload.ts --target <staging|production> --project-ref <ref> --verify-only
-- (or the upload run itself, which ends with the same pass) has downloaded ALL the files of the manifest from the bucket and
-- found every sha256 equal, and exited 0. The picture paths carry a version (caltracker/red/<folder>/<version>/N.webp), so an
-- old file can never pass as a redrawn one.
-- AFTER DEPLOY: select * from private.exercise_image_skips;  must return NO rows. A row there is an exercise left on its old
-- pictures (reason in the row): upload what is missing, then run apply_exercise_image_wave('wave-1') again, and look again.
-- Undo only restores a row nobody changed since (image_paths still equals what the wave set); the others are reported
-- as 'changed since' and left alone. The saved old value is kept per wave, so wave 2 can be undone after wave 1.

set local lock_timeout = '5s';

create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

-- The rows of each wave, kept so a skipped row can be re-run without passing the list again.
create table private.exercise_image_waves (
  wave text not null,
  external_id text not null,
  paths text[] not null check (cardinality(paths) between 1 and 2),
  primary key (wave, external_id)
);
-- The value a row had before a wave's first change (saved once per exercise and wave), for undo.
create table private.exercise_image_history (
  exercise_id uuid not null references public.exercises (id) on delete cascade,
  external_id text not null,
  wave text not null,
  old_image_paths text[] not null,
  new_image_paths text[] not null,
  changed_at timestamptz not null default now(),
  primary key (exercise_id, wave)
);
-- Rows the last run of a wave left out, and why. Empty once everything is in.
create table private.exercise_image_skips (
  wave text not null,
  external_id text not null,
  reason text not null,
  checked_at timestamptz not null default now(),
  primary key (wave, external_id)
);
alter table private.exercise_image_waves enable row level security;
alter table private.exercise_image_history enable row level security;
alter table private.exercise_image_skips enable row level security;
revoke all on table private.exercise_image_waves, private.exercise_image_history, private.exercise_image_skips
  from public, anon, authenticated, service_role;

-- Sets image_paths for the wave's built-in rows whose files (picture + preview, each) are all in the bucket.
-- p_rows: [{"external_id": "...", "paths": ["caltracker/red/x/0.webp", "caltracker/red/x/1.webp"]}]; null = the rows
-- stored by an earlier call for this wave. Never touches a coach's own exercise (workspace_id not null or source
-- not builtin); never a path outside caltracker/red/. Safe to run again: a row already set is reported "unchanged".
create function private.apply_exercise_image_wave(p_wave text, p_rows jsonb default null)
returns table (external_id text, outcome text, reason text)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  r record;
  ex record;
  p text;
  missing text;
begin
  if p_wave is null or p_wave = '' then raise exception 'wave name required'; end if;
  if p_rows is not null then
    if jsonb_typeof(p_rows) <> 'array' then raise exception 'p_rows must be a JSON array'; end if;
    insert into private.exercise_image_waves (wave, external_id, paths)
    select p_wave, x.external_id, x.paths
    from jsonb_to_recordset(p_rows) as x (external_id text, paths text[])
    on conflict (wave, external_id) do update set paths = excluded.paths;
  end if;

  for r in select w.external_id as eid, w.paths from private.exercise_image_waves w where w.wave = p_wave order by w.external_id loop
    external_id := r.eid; outcome := null; reason := null;
    select e.id, e.image_paths into ex from public.exercises e
      where e.external_id = r.eid and e.source = 'builtin' and e.workspace_id is null;
    if not found then
      outcome := 'skipped'; reason := 'no built-in exercise with this external_id';
    elsif exists (select 1 from unnest(r.paths) as q (path) where not starts_with(q.path, 'caltracker/red/') or q.path !~ '\.webp$') then
      outcome := 'skipped'; reason := 'path outside caltracker/red/ or not .webp';
    else
      select string_agg(f.name, ', ') into missing
      from (select q.path as name from unnest(r.paths) as q (path)
            union all select regexp_replace(q.path, '\.webp$', '-thumb.webp') from unnest(r.paths) as q (path)) f
      where not exists (select 1 from storage.objects o where o.bucket_id = 'exercise-images' and o.name = f.name);
      if missing is not null then
        outcome := 'skipped'; reason := 'file missing in the bucket: ' || missing;
      elsif ex.image_paths = r.paths then
        outcome := 'unchanged';
      else
        insert into private.exercise_image_history (exercise_id, external_id, wave, old_image_paths, new_image_paths)
        values (ex.id, r.eid, p_wave, ex.image_paths, r.paths)
        on conflict (exercise_id, wave) do update set new_image_paths = excluded.new_image_paths;
        update public.exercises set image_paths = r.paths where id = ex.id;
        outcome := 'set';
      end if;
    end if;
    if outcome = 'skipped' then
      insert into private.exercise_image_skips (wave, external_id, reason) values (p_wave, r.eid, reason)
      on conflict (wave, external_id) do update set reason = excluded.reason, checked_at = now();
      raise notice 'exercise pictures %: % skipped: %', p_wave, r.eid, reason;
    else
      delete from private.exercise_image_skips s where s.wave = p_wave and s.external_id = r.eid;
    end if;
    return next;
  end loop;
end;
$$;

-- Restores the saved old image_paths of the rows this wave changed AND that still hold what the wave set, then forgets
-- those history rows (a later re-apply saves the then-current value again). A row someone changed since (a coach tool,
-- a later wave, an import) is left alone, reported 'changed since', and its history row is kept.
create function private.undo_exercise_image_wave(p_wave text)
returns table (external_id text, outcome text)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  with restored as (
    update public.exercises e set image_paths = h.old_image_paths
    from private.exercise_image_history h
    where h.exercise_id = e.id and h.wave = p_wave and e.image_paths = h.new_image_paths
    returning e.id, h.external_id as eid
  ), gone as (
    delete from private.exercise_image_history h using restored r where h.exercise_id = r.id and h.wave = p_wave returning h.exercise_id
  ), kept as (
    select h.external_id as eid from private.exercise_image_history h
    where h.wave = p_wave and not exists (select 1 from restored r where r.id = h.exercise_id)
  )
  select r.eid, 'restored'::text from restored r
  union all
  select k.eid, 'changed since'::text from kept k;
  delete from private.exercise_image_skips s where s.wave = p_wave;
end;
$$;

revoke execute on function private.apply_exercise_image_wave(text, jsonb) from public, anon, authenticated, service_role;
revoke execute on function private.undo_exercise_image_wave(text) from public, anon, authenticated, service_role;

-- Wave 1 (made by scripts/exercise-pictures-red.ts; manifest in ~/sovafit-ops/exercise-drawings/upload-red/).
do $wave1$ begin
perform private.apply_exercise_image_wave('wave-1', $wave$[
  {"external_id": "Barbell_Bench_Press_-_Medium_Grip", "paths": ["caltracker/red/barbell-bench-press-medium-grip/3b5fe05a70/0.webp", "caltracker/red/barbell-bench-press-medium-grip/3b5fe05a70/1.webp"]},
  {"external_id": "Barbell_Squat", "paths": ["caltracker/red/barbell-squat/497abbe9b3/0.webp", "caltracker/red/barbell-squat/497abbe9b3/1.webp"]},
  {"external_id": "Wide-Grip_Lat_Pulldown", "paths": ["caltracker/red/wide-grip-lat-pulldown/7edc3c5dca/0.webp", "caltracker/red/wide-grip-lat-pulldown/7edc3c5dca/1.webp"]},
  {"external_id": "Leg_Press", "paths": ["caltracker/red/leg-press/fa8e5c33f2/0.webp", "caltracker/red/leg-press/fa8e5c33f2/1.webp"]},
  {"external_id": "Dumbbell_Bench_Press", "paths": ["caltracker/red/dumbbell-bench-press/dce4eb4d25/0.webp", "caltracker/red/dumbbell-bench-press/dce4eb4d25/1.webp"]},
  {"external_id": "Leg_Extensions", "paths": ["caltracker/red/leg-extensions/0c43a3b8a4/0.webp", "caltracker/red/leg-extensions/0c43a3b8a4/1.webp"]},
  {"external_id": "Seated_Cable_Rows", "paths": ["caltracker/red/seated-cable-rows/dc3487027e/0.webp", "caltracker/red/seated-cable-rows/dc3487027e/1.webp"]},
  {"external_id": "Dumbbell_Shoulder_Press", "paths": ["caltracker/red/dumbbell-shoulder-press/f57a1d6c22/0.webp", "caltracker/red/dumbbell-shoulder-press/f57a1d6c22/1.webp"]},
  {"external_id": "Dumbbell_Bicep_Curl", "paths": ["caltracker/red/dumbbell-bicep-curl/47ea54416c/0.webp", "caltracker/red/dumbbell-bicep-curl/47ea54416c/1.webp"]},
  {"external_id": "Triceps_Pushdown", "paths": ["caltracker/red/triceps-pushdown/5973b3e8ab/0.webp", "caltracker/red/triceps-pushdown/5973b3e8ab/1.webp"]},
  {"external_id": "Barbell_Curl", "paths": ["caltracker/red/barbell-curl/f04edb4961/0.webp", "caltracker/red/barbell-curl/f04edb4961/1.webp"]},
  {"external_id": "Barbell_Hip_Thrust", "paths": ["caltracker/red/barbell-hip-thrust/5f7b58c949/0.webp", "caltracker/red/barbell-hip-thrust/5f7b58c949/1.webp"]},
  {"external_id": "Face_Pull", "paths": ["caltracker/red/face-pull/8d470ebe98/0.webp", "caltracker/red/face-pull/8d470ebe98/1.webp"]},
  {"external_id": "Goblet_Squat", "paths": ["caltracker/red/goblet-squat/bad9cd0548/0.webp", "caltracker/red/goblet-squat/bad9cd0548/1.webp"]},
  {"external_id": "Plank", "paths": ["caltracker/red/plank/a55761a36f/0.webp"]},
  {"external_id": "caltracker:dumbbell-romanian-deadlift", "paths": ["caltracker/red/caltracker-dumbbell-romanian-deadlift/1c7cd96220/0.webp", "caltracker/red/caltracker-dumbbell-romanian-deadlift/1c7cd96220/1.webp"]},
  {"external_id": "Barbell_Incline_Bench_Press_-_Medium_Grip", "paths": ["caltracker/red/barbell-incline-bench-press-medium-grip/fe6424d380/0.webp", "caltracker/red/barbell-incline-bench-press-medium-grip/fe6424d380/1.webp"]},
  {"external_id": "Standing_Calf_Raises", "paths": ["caltracker/red/standing-calf-raises/4f753e42fe/0.webp", "caltracker/red/standing-calf-raises/4f753e42fe/1.webp"]},
  {"external_id": "Butterfly", "paths": ["caltracker/red/butterfly/b94573b7a8/0.webp", "caltracker/red/butterfly/b94573b7a8/1.webp"]},
  {"external_id": "Cable_Crossover", "paths": ["caltracker/red/cable-crossover/43968a90f4/0.webp", "caltracker/red/cable-crossover/43968a90f4/1.webp"]},
  {"external_id": "Crunches", "paths": ["caltracker/red/crunches/3af89e60c4/0.webp", "caltracker/red/crunches/3af89e60c4/1.webp"]},
  {"external_id": "Hanging_Leg_Raise", "paths": ["caltracker/red/hanging-leg-raise/cddb45a5bc/0.webp", "caltracker/red/hanging-leg-raise/cddb45a5bc/1.webp"]},
  {"external_id": "Barbell_Shoulder_Press", "paths": ["caltracker/red/barbell-shoulder-press/4f00cfaddd/0.webp", "caltracker/red/barbell-shoulder-press/4f00cfaddd/1.webp"]},
  {"external_id": "Bodyweight_Squat", "paths": ["caltracker/red/bodyweight-squat/0de4026db9/0.webp", "caltracker/red/bodyweight-squat/0de4026db9/1.webp"]},
  {"external_id": "Triceps_Pushdown_-_Rope_Attachment", "paths": ["caltracker/red/triceps-pushdown-rope-attachment/6ac56a4157/0.webp", "caltracker/red/triceps-pushdown-rope-attachment/6ac56a4157/1.webp"]},
  {"external_id": "Split_Squat_with_Dumbbells", "paths": ["caltracker/red/split-squat-with-dumbbells/1da147a92b/0.webp", "caltracker/red/split-squat-with-dumbbells/1da147a92b/1.webp"]},
  {"external_id": "EZ-Bar_Curl", "paths": ["caltracker/red/ez-bar-curl/2284ef7ac8/0.webp", "caltracker/red/ez-bar-curl/2284ef7ac8/1.webp"]},
  {"external_id": "Cable_Rope_Overhead_Triceps_Extension", "paths": ["caltracker/red/cable-rope-overhead-triceps-extension/48fa0327eb/0.webp", "caltracker/red/cable-rope-overhead-triceps-extension/48fa0327eb/1.webp"]},
  {"external_id": "Dumbbell_Skull_Crusher", "paths": ["caltracker/red/dumbbell-skull-crusher/03635f7e66/0.webp", "caltracker/red/dumbbell-skull-crusher/03635f7e66/1.webp"]},
  {"external_id": "EZ-Bar_Skullcrusher", "paths": ["caltracker/red/ez-bar-skullcrusher/4bb22bdd6d/0.webp", "caltracker/red/ez-bar-skullcrusher/4bb22bdd6d/1.webp"]},
  {"external_id": "Dumbbell_Flyes", "paths": ["caltracker/red/dumbbell-flyes/dc9bdcc955/0.webp", "caltracker/red/dumbbell-flyes/dc9bdcc955/1.webp"]},
  {"external_id": "caltracker:dumbbell-walking-lunge", "paths": ["caltracker/red/caltracker-dumbbell-walking-lunge/47ab48086c/0.webp", "caltracker/red/caltracker-dumbbell-walking-lunge/47ab48086c/1.webp"]},
  {"external_id": "Preacher_Curl", "paths": ["caltracker/red/preacher-curl/84f7547630/0.webp", "caltracker/red/preacher-curl/84f7547630/1.webp"]},
  {"external_id": "caltracker:hip-thrust-machine", "paths": ["caltracker/red/caltracker-hip-thrust-machine/4cad63cbaa/0.webp", "caltracker/red/caltracker-hip-thrust-machine/4cad63cbaa/1.webp"]},
  {"external_id": "Thigh_Abductor", "paths": ["caltracker/red/thigh-abductor/9fbb12cf54/0.webp", "caltracker/red/thigh-abductor/9fbb12cf54/1.webp"]},
  {"external_id": "Thigh_Adductor", "paths": ["caltracker/red/thigh-adductor/d7f315c320/0.webp", "caltracker/red/thigh-adductor/d7f315c320/1.webp"]},
  {"external_id": "caltracker:machine-assisted-pull-up", "paths": ["caltracker/red/caltracker-machine-assisted-pull-up/d823c35b7f/0.webp", "caltracker/red/caltracker-machine-assisted-pull-up/d823c35b7f/1.webp"]},
  {"external_id": "Machine_Shoulder_Military_Press", "paths": ["caltracker/red/machine-shoulder-military-press/27cd8e014d/0.webp", "caltracker/red/machine-shoulder-military-press/27cd8e014d/1.webp"]},
  {"external_id": "Seated_Dumbbell_Press", "paths": ["caltracker/red/seated-dumbbell-press/5ee55b4e76/0.webp", "caltracker/red/seated-dumbbell-press/5ee55b4e76/1.webp"]},
  {"external_id": "Arnold_Dumbbell_Press", "paths": ["caltracker/red/arnold-dumbbell-press/ef72c028ab/0.webp", "caltracker/red/arnold-dumbbell-press/ef72c028ab/1.webp"]},
  {"external_id": "Dumbbell_Shrug", "paths": ["caltracker/red/dumbbell-shrug/5deb9dbb04/0.webp", "caltracker/red/dumbbell-shrug/5deb9dbb04/1.webp"]},
  {"external_id": "Barbell_Shrug", "paths": ["caltracker/red/barbell-shrug/6003a50cd1/0.webp", "caltracker/red/barbell-shrug/6003a50cd1/1.webp"]},
  {"external_id": "Dumbbell_Step_Ups", "paths": ["caltracker/red/dumbbell-step-ups/bfbf867516/0.webp", "caltracker/red/dumbbell-step-ups/bfbf867516/1.webp"]},
  {"external_id": "Hack_Squat", "paths": ["caltracker/red/hack-squat/2edc6071c7/0.webp", "caltracker/red/hack-squat/2edc6071c7/1.webp"]},
  {"external_id": "Reverse_Machine_Flyes", "paths": ["caltracker/red/reverse-machine-flyes/3517d1ecb8/0.webp", "caltracker/red/reverse-machine-flyes/3517d1ecb8/1.webp"]},
  {"external_id": "Smith_Machine_Squat", "paths": ["caltracker/red/smith-machine-squat/54dce69fb0/0.webp", "caltracker/red/smith-machine-squat/54dce69fb0/1.webp"]},
  {"external_id": "Close-Grip_Front_Lat_Pulldown", "paths": ["caltracker/red/close-grip-front-lat-pulldown/cbdf307c5e/0.webp", "caltracker/red/close-grip-front-lat-pulldown/cbdf307c5e/1.webp"]},
  {"external_id": "V-Bar_Pulldown", "paths": ["caltracker/red/v-bar-pulldown/81ce7a81c1/0.webp", "caltracker/red/v-bar-pulldown/81ce7a81c1/1.webp"]},
  {"external_id": "Underhand_Cable_Pulldowns", "paths": ["caltracker/red/underhand-cable-pulldowns/02813472d9/0.webp", "caltracker/red/underhand-cable-pulldowns/02813472d9/1.webp"]},
  {"external_id": "Straight-Arm_Pulldown", "paths": ["caltracker/red/straight-arm-pulldown/a62f1dd861/0.webp", "caltracker/red/straight-arm-pulldown/a62f1dd861/1.webp"]},
  {"external_id": "T-Bar_Row_with_Handle", "paths": ["caltracker/red/t-bar-row-with-handle/1d6614ac44/0.webp", "caltracker/red/t-bar-row-with-handle/1d6614ac44/1.webp"]},
  {"external_id": "Front_Barbell_Squat", "paths": ["caltracker/red/front-barbell-squat/b1b966b5f5/0.webp", "caltracker/red/front-barbell-squat/b1b966b5f5/1.webp"]},
  {"external_id": "Trap_Bar_Deadlift", "paths": ["caltracker/red/trap-bar-deadlift/c6ab14ab91/0.webp", "caltracker/red/trap-bar-deadlift/c6ab14ab91/1.webp"]},
  {"external_id": "Stiff-Legged_Barbell_Deadlift", "paths": ["caltracker/red/stiff-legged-barbell-deadlift/29082aa786/0.webp", "caltracker/red/stiff-legged-barbell-deadlift/29082aa786/1.webp"]},
  {"external_id": "Hyperextensions_Back_Extensions", "paths": ["caltracker/red/hyperextensions-back-extensions/4e71646c92/0.webp", "caltracker/red/hyperextensions-back-extensions/4e71646c92/1.webp"]},
  {"external_id": "Decline_Barbell_Bench_Press", "paths": ["caltracker/red/decline-barbell-bench-press/57d9208396/0.webp", "caltracker/red/decline-barbell-bench-press/57d9208396/1.webp"]},
  {"external_id": "Incline_Dumbbell_Curl", "paths": ["caltracker/red/incline-dumbbell-curl/ebb7a6369c/0.webp", "caltracker/red/incline-dumbbell-curl/ebb7a6369c/1.webp"]},
  {"external_id": "Concentration_Curls", "paths": ["caltracker/red/concentration-curls/6eb8a5467c/0.webp", "caltracker/red/concentration-curls/6eb8a5467c/1.webp"]},
  {"external_id": "Standing_Biceps_Cable_Curl", "paths": ["caltracker/red/standing-biceps-cable-curl/44d1b72b48/0.webp", "caltracker/red/standing-biceps-cable-curl/44d1b72b48/1.webp"]},
  {"external_id": "Cable_Hammer_Curls_-_Rope_Attachment", "paths": ["caltracker/red/cable-hammer-curls-rope-attachment/32c5b0b9af/0.webp", "caltracker/red/cable-hammer-curls-rope-attachment/32c5b0b9af/1.webp"]},
  {"external_id": "Tricep_Dumbbell_Kickback", "paths": ["caltracker/red/tricep-dumbbell-kickback/199b3f949f/0.webp", "caltracker/red/tricep-dumbbell-kickback/199b3f949f/1.webp"]},
  {"external_id": "Bench_Dips", "paths": ["caltracker/red/bench-dips/fbd1b004c2/0.webp", "caltracker/red/bench-dips/fbd1b004c2/1.webp"]},
  {"external_id": "Front_Dumbbell_Raise", "paths": ["caltracker/red/front-dumbbell-raise/90a3eb06be/0.webp", "caltracker/red/front-dumbbell-raise/90a3eb06be/1.webp"]},
  {"external_id": "Reverse_Flyes", "paths": ["caltracker/red/reverse-flyes/0afafaa90c/0.webp", "caltracker/red/reverse-flyes/0afafaa90c/1.webp"]},
  {"external_id": "Seated_Side_Lateral_Raise", "paths": ["caltracker/red/seated-side-lateral-raise/d173cfdc16/0.webp", "caltracker/red/seated-side-lateral-raise/d173cfdc16/1.webp"]},
  {"external_id": "Cable_Crunch", "paths": ["caltracker/red/cable-crunch/0c7123a5ec/0.webp", "caltracker/red/cable-crunch/0c7123a5ec/1.webp"]},
  {"external_id": "Russian_Twist", "paths": ["caltracker/red/russian-twist/ce595c39e6/0.webp", "caltracker/red/russian-twist/ce595c39e6/1.webp"]},
  {"external_id": "caltracker:medicine-ball-russian-twist", "paths": ["caltracker/red/caltracker-medicine-ball-russian-twist/5e4846e5aa/0.webp", "caltracker/red/caltracker-medicine-ball-russian-twist/5e4846e5aa/1.webp"]},
  {"external_id": "Dead_Bug", "paths": ["caltracker/red/dead-bug/27cec7c7ef/0.webp", "caltracker/red/dead-bug/27cec7c7ef/1.webp"]},
  {"external_id": "caltracker:bird-dog", "paths": ["caltracker/red/caltracker-bird-dog/fb26a62f92/0.webp", "caltracker/red/caltracker-bird-dog/fb26a62f92/1.webp"]},
  {"external_id": "Side_Bridge", "paths": ["caltracker/red/side-bridge/6096b279c5/0.webp"]},
  {"external_id": "Reverse_Crunch", "paths": ["caltracker/red/reverse-crunch/129ef07052/0.webp", "caltracker/red/reverse-crunch/129ef07052/1.webp"]},
  {"external_id": "Sit-Up", "paths": ["caltracker/red/sit-up/6a7524d514/0.webp", "caltracker/red/sit-up/6a7524d514/1.webp"]},
  {"external_id": "Ab_Roller", "paths": ["caltracker/red/ab-roller/eae2784ee6/0.webp", "caltracker/red/ab-roller/eae2784ee6/1.webp"]},
  {"external_id": "caltracker:burpee", "paths": ["caltracker/red/caltracker-burpee/0c02ef677e/0.webp", "caltracker/red/caltracker-burpee/0c02ef677e/1.webp"]},
  {"external_id": "caltracker:kettlebell-sumo-squat", "paths": ["caltracker/red/caltracker-kettlebell-sumo-squat/78a9753f6f/0.webp", "caltracker/red/caltracker-kettlebell-sumo-squat/78a9753f6f/1.webp"]},
  {"external_id": "Farmers_Walk", "paths": ["caltracker/red/farmers-walk/605c46e7c1/0.webp", "caltracker/red/farmers-walk/605c46e7c1/1.webp"]},
  {"external_id": "caltracker:suitcase-carry", "paths": ["caltracker/red/caltracker-suitcase-carry/e4affd5558/0.webp", "caltracker/red/caltracker-suitcase-carry/e4affd5558/1.webp"]},
  {"external_id": "Standing_Dumbbell_Press", "paths": ["caltracker/red/standing-dumbbell-press/c4f5cfddb9/0.webp", "caltracker/red/standing-dumbbell-press/c4f5cfddb9/1.webp"]},
  {"external_id": "Standing_Alternating_Dumbbell_Press", "paths": ["caltracker/red/standing-alternating-dumbbell-press/4167441fb2/0.webp", "caltracker/red/standing-alternating-dumbbell-press/4167441fb2/1.webp"]},
  {"external_id": "Dumbbell_Rear_Lunge", "paths": ["caltracker/red/dumbbell-rear-lunge/450b9caf9d/0.webp", "caltracker/red/dumbbell-rear-lunge/450b9caf9d/1.webp"]},
  {"external_id": "Barbell_Lunge", "paths": ["caltracker/red/barbell-lunge/7165d77741/0.webp", "caltracker/red/barbell-lunge/7165d77741/1.webp"]},
  {"external_id": "Barbell_Walking_Lunge", "paths": ["caltracker/red/barbell-walking-lunge/4dfed371c8/0.webp", "caltracker/red/barbell-walking-lunge/4dfed371c8/1.webp"]},
  {"external_id": "Bodyweight_Walking_Lunge", "paths": ["caltracker/red/bodyweight-walking-lunge/7bff5ce832/0.webp", "caltracker/red/bodyweight-walking-lunge/7bff5ce832/1.webp"]},
  {"external_id": "Barbell_Full_Squat", "paths": ["caltracker/red/barbell-full-squat/405118d830/0.webp", "caltracker/red/barbell-full-squat/405118d830/1.webp"]},
  {"external_id": "Incline_Push-Up", "paths": ["caltracker/red/incline-push-up/4fb7797de0/0.webp", "caltracker/red/incline-push-up/4fb7797de0/1.webp"]},
  {"external_id": "Decline_Push-Up", "paths": ["caltracker/red/decline-push-up/4822489c2c/0.webp", "caltracker/red/decline-push-up/4822489c2c/1.webp"]},
  {"external_id": "Push-Ups_-_Close_Triceps_Position", "paths": ["caltracker/red/push-ups-close-triceps-position/ea3b2e510d/0.webp", "caltracker/red/push-ups-close-triceps-position/ea3b2e510d/1.webp"]},
  {"external_id": "Inverted_Row", "paths": ["caltracker/red/inverted-row/ac848fbffe/0.webp", "caltracker/red/inverted-row/ac848fbffe/1.webp"]},
  {"external_id": "Leverage_Iso_Row", "paths": ["caltracker/red/leverage-iso-row/1a1f8b0cdd/0.webp", "caltracker/red/leverage-iso-row/1a1f8b0cdd/1.webp"]},
  {"external_id": "Leverage_High_Row", "paths": ["caltracker/red/leverage-high-row/2556ad6fff/0.webp", "caltracker/red/leverage-high-row/2556ad6fff/1.webp"]},
  {"external_id": "Leverage_Chest_Press", "paths": ["caltracker/red/leverage-chest-press/ed2acd154f/0.webp", "caltracker/red/leverage-chest-press/ed2acd154f/1.webp"]},
  {"external_id": "Decline_Cable_Fly", "paths": ["caltracker/red/decline-cable-fly/25ebb12782/0.webp", "caltracker/red/decline-cable-fly/25ebb12782/1.webp"]},
  {"external_id": "caltracker:heel-elevated-goblet-squat", "paths": ["caltracker/red/caltracker-heel-elevated-goblet-squat/e9cc71bd03/0.webp", "caltracker/red/caltracker-heel-elevated-goblet-squat/e9cc71bd03/1.webp"]}
]$wave$::jsonb);
end $wave1$;
