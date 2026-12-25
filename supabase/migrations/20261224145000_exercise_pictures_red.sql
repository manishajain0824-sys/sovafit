-- New red-muscle pictures for built-in exercises (plan ~/sovafit-ops/plans/exercise-pictures-red-muscle.md).
-- Data and private bookkeeping only: no public table, policy or app-facing function changes.
--
-- Deploy order: the files (caltracker/red/<folder>/{0,1}.webp + -thumb.webp, made by scripts/exercise-pictures-red.ts)
-- go into the exercise-images bucket BEFORE this migration. A migration runs once, so a row whose files are not there yet
-- is NOT lost: it is recorded in private.exercise_image_skips with the reason, and the same wave is re-run later with
--   select * from private.apply_exercise_image_wave('wave-1');     -- uses the rows stored by the first call
-- (run as the database owner; nobody else can execute it). Going back, for one wave:
--   select * from private.undo_exercise_image_wave('wave-1');
-- The new paths sit beside the old files; nothing is overwritten or deleted. The apps show every path under
-- caltracker/ (packages/shared own-images.ts), so no app update is needed.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

-- The rows of each wave, kept so a skipped row can be re-run without passing the list again.
create table private.exercise_image_waves (
  wave text not null,
  external_id text not null,
  paths text[] not null check (cardinality(paths) between 1 and 2),
  primary key (wave, external_id)
);
-- The value a row had before its first change (saved once per exercise), for undo.
create table private.exercise_image_history (
  exercise_id uuid primary key references public.exercises (id) on delete cascade,
  external_id text not null,
  wave text not null,
  old_image_paths text[] not null,
  new_image_paths text[] not null,
  changed_at timestamptz not null default now()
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
        on conflict (exercise_id) do update set new_image_paths = excluded.new_image_paths;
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

-- Restores the saved old image_paths of every row this wave changed, then forgets them (so a later re-apply saves
-- the then-current value again). A row changed by a later wave is restored to its value from before the first change.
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
    where h.exercise_id = e.id and h.wave = p_wave
    returning e.id, h.external_id as eid
  ), gone as (
    delete from private.exercise_image_history h using restored r where h.exercise_id = r.id returning h.exercise_id
  )
  select r.eid, 'restored'::text from restored r;
  delete from private.exercise_image_skips s where s.wave = p_wave;
end;
$$;

revoke execute on function private.apply_exercise_image_wave(text, jsonb) from public, anon, authenticated, service_role;
revoke execute on function private.undo_exercise_image_wave(text) from public, anon, authenticated, service_role;

-- Wave 1 (made by scripts/exercise-pictures-red.ts; manifest in ~/sovafit-ops/exercise-drawings/upload-red/).
do $wave1$ begin
perform private.apply_exercise_image_wave('wave-1', $wave$[
  {"external_id": "Barbell_Bench_Press_-_Medium_Grip", "paths": ["caltracker/red/barbell-bench-press-medium-grip/0.webp", "caltracker/red/barbell-bench-press-medium-grip/1.webp"]},
  {"external_id": "Barbell_Squat", "paths": ["caltracker/red/barbell-squat/0.webp", "caltracker/red/barbell-squat/1.webp"]},
  {"external_id": "Wide-Grip_Lat_Pulldown", "paths": ["caltracker/red/wide-grip-lat-pulldown/0.webp", "caltracker/red/wide-grip-lat-pulldown/1.webp"]},
  {"external_id": "Leg_Press", "paths": ["caltracker/red/leg-press/0.webp", "caltracker/red/leg-press/1.webp"]},
  {"external_id": "Dumbbell_Bench_Press", "paths": ["caltracker/red/dumbbell-bench-press/0.webp", "caltracker/red/dumbbell-bench-press/1.webp"]},
  {"external_id": "Leg_Extensions", "paths": ["caltracker/red/leg-extensions/0.webp", "caltracker/red/leg-extensions/1.webp"]},
  {"external_id": "Seated_Cable_Rows", "paths": ["caltracker/red/seated-cable-rows/0.webp", "caltracker/red/seated-cable-rows/1.webp"]},
  {"external_id": "Dumbbell_Shoulder_Press", "paths": ["caltracker/red/dumbbell-shoulder-press/0.webp", "caltracker/red/dumbbell-shoulder-press/1.webp"]},
  {"external_id": "Dumbbell_Bicep_Curl", "paths": ["caltracker/red/dumbbell-bicep-curl/0.webp", "caltracker/red/dumbbell-bicep-curl/1.webp"]},
  {"external_id": "Triceps_Pushdown", "paths": ["caltracker/red/triceps-pushdown/0.webp", "caltracker/red/triceps-pushdown/1.webp"]},
  {"external_id": "Barbell_Curl", "paths": ["caltracker/red/barbell-curl/0.webp", "caltracker/red/barbell-curl/1.webp"]},
  {"external_id": "Barbell_Hip_Thrust", "paths": ["caltracker/red/barbell-hip-thrust/0.webp", "caltracker/red/barbell-hip-thrust/1.webp"]},
  {"external_id": "Face_Pull", "paths": ["caltracker/red/face-pull/0.webp", "caltracker/red/face-pull/1.webp"]},
  {"external_id": "Goblet_Squat", "paths": ["caltracker/red/goblet-squat/0.webp", "caltracker/red/goblet-squat/1.webp"]},
  {"external_id": "Plank", "paths": ["caltracker/red/plank/0.webp"]},
  {"external_id": "caltracker:dumbbell-romanian-deadlift", "paths": ["caltracker/red/caltracker-dumbbell-romanian-deadlift/0.webp", "caltracker/red/caltracker-dumbbell-romanian-deadlift/1.webp"]},
  {"external_id": "Barbell_Incline_Bench_Press_-_Medium_Grip", "paths": ["caltracker/red/barbell-incline-bench-press-medium-grip/0.webp", "caltracker/red/barbell-incline-bench-press-medium-grip/1.webp"]},
  {"external_id": "Standing_Calf_Raises", "paths": ["caltracker/red/standing-calf-raises/0.webp", "caltracker/red/standing-calf-raises/1.webp"]},
  {"external_id": "Butterfly", "paths": ["caltracker/red/butterfly/0.webp", "caltracker/red/butterfly/1.webp"]},
  {"external_id": "Cable_Crossover", "paths": ["caltracker/red/cable-crossover/0.webp", "caltracker/red/cable-crossover/1.webp"]},
  {"external_id": "Crunches", "paths": ["caltracker/red/crunches/0.webp", "caltracker/red/crunches/1.webp"]},
  {"external_id": "Hanging_Leg_Raise", "paths": ["caltracker/red/hanging-leg-raise/0.webp", "caltracker/red/hanging-leg-raise/1.webp"]},
  {"external_id": "Barbell_Shoulder_Press", "paths": ["caltracker/red/barbell-shoulder-press/0.webp", "caltracker/red/barbell-shoulder-press/1.webp"]},
  {"external_id": "Bodyweight_Squat", "paths": ["caltracker/red/bodyweight-squat/0.webp", "caltracker/red/bodyweight-squat/1.webp"]},
  {"external_id": "Triceps_Pushdown_-_Rope_Attachment", "paths": ["caltracker/red/triceps-pushdown-rope-attachment/0.webp", "caltracker/red/triceps-pushdown-rope-attachment/1.webp"]},
  {"external_id": "Split_Squat_with_Dumbbells", "paths": ["caltracker/red/split-squat-with-dumbbells/0.webp", "caltracker/red/split-squat-with-dumbbells/1.webp"]},
  {"external_id": "EZ-Bar_Curl", "paths": ["caltracker/red/ez-bar-curl/0.webp", "caltracker/red/ez-bar-curl/1.webp"]},
  {"external_id": "Cable_Rope_Overhead_Triceps_Extension", "paths": ["caltracker/red/cable-rope-overhead-triceps-extension/0.webp", "caltracker/red/cable-rope-overhead-triceps-extension/1.webp"]},
  {"external_id": "Dumbbell_Skull_Crusher", "paths": ["caltracker/red/dumbbell-skull-crusher/0.webp", "caltracker/red/dumbbell-skull-crusher/1.webp"]},
  {"external_id": "EZ-Bar_Skullcrusher", "paths": ["caltracker/red/ez-bar-skullcrusher/0.webp", "caltracker/red/ez-bar-skullcrusher/1.webp"]},
  {"external_id": "Dumbbell_Flyes", "paths": ["caltracker/red/dumbbell-flyes/0.webp", "caltracker/red/dumbbell-flyes/1.webp"]},
  {"external_id": "caltracker:dumbbell-walking-lunge", "paths": ["caltracker/red/caltracker-dumbbell-walking-lunge/0.webp", "caltracker/red/caltracker-dumbbell-walking-lunge/1.webp"]},
  {"external_id": "Preacher_Curl", "paths": ["caltracker/red/preacher-curl/0.webp", "caltracker/red/preacher-curl/1.webp"]},
  {"external_id": "caltracker:hip-thrust-machine", "paths": ["caltracker/red/caltracker-hip-thrust-machine/0.webp", "caltracker/red/caltracker-hip-thrust-machine/1.webp"]},
  {"external_id": "Thigh_Abductor", "paths": ["caltracker/red/thigh-abductor/0.webp", "caltracker/red/thigh-abductor/1.webp"]},
  {"external_id": "Thigh_Adductor", "paths": ["caltracker/red/thigh-adductor/0.webp", "caltracker/red/thigh-adductor/1.webp"]},
  {"external_id": "caltracker:machine-assisted-pull-up", "paths": ["caltracker/red/caltracker-machine-assisted-pull-up/0.webp", "caltracker/red/caltracker-machine-assisted-pull-up/1.webp"]},
  {"external_id": "Machine_Shoulder_Military_Press", "paths": ["caltracker/red/machine-shoulder-military-press/0.webp", "caltracker/red/machine-shoulder-military-press/1.webp"]},
  {"external_id": "Seated_Dumbbell_Press", "paths": ["caltracker/red/seated-dumbbell-press/0.webp", "caltracker/red/seated-dumbbell-press/1.webp"]},
  {"external_id": "Arnold_Dumbbell_Press", "paths": ["caltracker/red/arnold-dumbbell-press/0.webp", "caltracker/red/arnold-dumbbell-press/1.webp"]},
  {"external_id": "Dumbbell_Shrug", "paths": ["caltracker/red/dumbbell-shrug/0.webp", "caltracker/red/dumbbell-shrug/1.webp"]},
  {"external_id": "Barbell_Shrug", "paths": ["caltracker/red/barbell-shrug/0.webp", "caltracker/red/barbell-shrug/1.webp"]},
  {"external_id": "Dumbbell_Step_Ups", "paths": ["caltracker/red/dumbbell-step-ups/0.webp", "caltracker/red/dumbbell-step-ups/1.webp"]},
  {"external_id": "Hack_Squat", "paths": ["caltracker/red/hack-squat/0.webp", "caltracker/red/hack-squat/1.webp"]},
  {"external_id": "Reverse_Machine_Flyes", "paths": ["caltracker/red/reverse-machine-flyes/0.webp", "caltracker/red/reverse-machine-flyes/1.webp"]},
  {"external_id": "Smith_Machine_Squat", "paths": ["caltracker/red/smith-machine-squat/0.webp", "caltracker/red/smith-machine-squat/1.webp"]},
  {"external_id": "Close-Grip_Front_Lat_Pulldown", "paths": ["caltracker/red/close-grip-front-lat-pulldown/0.webp", "caltracker/red/close-grip-front-lat-pulldown/1.webp"]},
  {"external_id": "V-Bar_Pulldown", "paths": ["caltracker/red/v-bar-pulldown/0.webp", "caltracker/red/v-bar-pulldown/1.webp"]},
  {"external_id": "Underhand_Cable_Pulldowns", "paths": ["caltracker/red/underhand-cable-pulldowns/0.webp", "caltracker/red/underhand-cable-pulldowns/1.webp"]},
  {"external_id": "Straight-Arm_Pulldown", "paths": ["caltracker/red/straight-arm-pulldown/0.webp", "caltracker/red/straight-arm-pulldown/1.webp"]},
  {"external_id": "T-Bar_Row_with_Handle", "paths": ["caltracker/red/t-bar-row-with-handle/0.webp", "caltracker/red/t-bar-row-with-handle/1.webp"]},
  {"external_id": "Front_Barbell_Squat", "paths": ["caltracker/red/front-barbell-squat/0.webp", "caltracker/red/front-barbell-squat/1.webp"]},
  {"external_id": "Trap_Bar_Deadlift", "paths": ["caltracker/red/trap-bar-deadlift/0.webp", "caltracker/red/trap-bar-deadlift/1.webp"]},
  {"external_id": "Stiff-Legged_Barbell_Deadlift", "paths": ["caltracker/red/stiff-legged-barbell-deadlift/0.webp", "caltracker/red/stiff-legged-barbell-deadlift/1.webp"]},
  {"external_id": "Hyperextensions_Back_Extensions", "paths": ["caltracker/red/hyperextensions-back-extensions/0.webp", "caltracker/red/hyperextensions-back-extensions/1.webp"]},
  {"external_id": "Close-Grip_Barbell_Bench_Press", "paths": ["caltracker/red/close-grip-barbell-bench-press/0.webp", "caltracker/red/close-grip-barbell-bench-press/1.webp"]},
  {"external_id": "Decline_Barbell_Bench_Press", "paths": ["caltracker/red/decline-barbell-bench-press/0.webp", "caltracker/red/decline-barbell-bench-press/1.webp"]},
  {"external_id": "Incline_Dumbbell_Curl", "paths": ["caltracker/red/incline-dumbbell-curl/0.webp", "caltracker/red/incline-dumbbell-curl/1.webp"]},
  {"external_id": "Concentration_Curls", "paths": ["caltracker/red/concentration-curls/0.webp", "caltracker/red/concentration-curls/1.webp"]},
  {"external_id": "Standing_Biceps_Cable_Curl", "paths": ["caltracker/red/standing-biceps-cable-curl/0.webp", "caltracker/red/standing-biceps-cable-curl/1.webp"]},
  {"external_id": "Cable_Hammer_Curls_-_Rope_Attachment", "paths": ["caltracker/red/cable-hammer-curls-rope-attachment/0.webp", "caltracker/red/cable-hammer-curls-rope-attachment/1.webp"]},
  {"external_id": "Tricep_Dumbbell_Kickback", "paths": ["caltracker/red/tricep-dumbbell-kickback/0.webp", "caltracker/red/tricep-dumbbell-kickback/1.webp"]},
  {"external_id": "Bench_Dips", "paths": ["caltracker/red/bench-dips/0.webp", "caltracker/red/bench-dips/1.webp"]},
  {"external_id": "Front_Dumbbell_Raise", "paths": ["caltracker/red/front-dumbbell-raise/0.webp", "caltracker/red/front-dumbbell-raise/1.webp"]},
  {"external_id": "Reverse_Flyes", "paths": ["caltracker/red/reverse-flyes/0.webp", "caltracker/red/reverse-flyes/1.webp"]},
  {"external_id": "Seated_Side_Lateral_Raise", "paths": ["caltracker/red/seated-side-lateral-raise/0.webp", "caltracker/red/seated-side-lateral-raise/1.webp"]},
  {"external_id": "Cable_Crunch", "paths": ["caltracker/red/cable-crunch/0.webp", "caltracker/red/cable-crunch/1.webp"]},
  {"external_id": "Russian_Twist", "paths": ["caltracker/red/russian-twist/0.webp", "caltracker/red/russian-twist/1.webp"]},
  {"external_id": "caltracker:medicine-ball-russian-twist", "paths": ["caltracker/red/caltracker-medicine-ball-russian-twist/0.webp", "caltracker/red/caltracker-medicine-ball-russian-twist/1.webp"]},
  {"external_id": "Dead_Bug", "paths": ["caltracker/red/dead-bug/0.webp", "caltracker/red/dead-bug/1.webp"]},
  {"external_id": "caltracker:bird-dog", "paths": ["caltracker/red/caltracker-bird-dog/0.webp", "caltracker/red/caltracker-bird-dog/1.webp"]},
  {"external_id": "Side_Bridge", "paths": ["caltracker/red/side-bridge/0.webp"]},
  {"external_id": "Reverse_Crunch", "paths": ["caltracker/red/reverse-crunch/0.webp", "caltracker/red/reverse-crunch/1.webp"]},
  {"external_id": "Sit-Up", "paths": ["caltracker/red/sit-up/0.webp", "caltracker/red/sit-up/1.webp"]},
  {"external_id": "Ab_Roller", "paths": ["caltracker/red/ab-roller/0.webp", "caltracker/red/ab-roller/1.webp"]},
  {"external_id": "caltracker:burpee", "paths": ["caltracker/red/caltracker-burpee/0.webp", "caltracker/red/caltracker-burpee/1.webp"]},
  {"external_id": "caltracker:kettlebell-sumo-squat", "paths": ["caltracker/red/caltracker-kettlebell-sumo-squat/0.webp", "caltracker/red/caltracker-kettlebell-sumo-squat/1.webp"]},
  {"external_id": "Farmers_Walk", "paths": ["caltracker/red/farmers-walk/0.webp", "caltracker/red/farmers-walk/1.webp"]},
  {"external_id": "caltracker:suitcase-carry", "paths": ["caltracker/red/caltracker-suitcase-carry/0.webp", "caltracker/red/caltracker-suitcase-carry/1.webp"]},
  {"external_id": "Standing_Dumbbell_Press", "paths": ["caltracker/red/standing-dumbbell-press/0.webp", "caltracker/red/standing-dumbbell-press/1.webp"]},
  {"external_id": "Standing_Alternating_Dumbbell_Press", "paths": ["caltracker/red/standing-alternating-dumbbell-press/0.webp", "caltracker/red/standing-alternating-dumbbell-press/1.webp"]},
  {"external_id": "Dumbbell_Rear_Lunge", "paths": ["caltracker/red/dumbbell-rear-lunge/0.webp", "caltracker/red/dumbbell-rear-lunge/1.webp"]},
  {"external_id": "Barbell_Lunge", "paths": ["caltracker/red/barbell-lunge/0.webp", "caltracker/red/barbell-lunge/1.webp"]},
  {"external_id": "Barbell_Walking_Lunge", "paths": ["caltracker/red/barbell-walking-lunge/0.webp", "caltracker/red/barbell-walking-lunge/1.webp"]},
  {"external_id": "Bodyweight_Walking_Lunge", "paths": ["caltracker/red/bodyweight-walking-lunge/0.webp", "caltracker/red/bodyweight-walking-lunge/1.webp"]},
  {"external_id": "Barbell_Full_Squat", "paths": ["caltracker/red/barbell-full-squat/0.webp", "caltracker/red/barbell-full-squat/1.webp"]},
  {"external_id": "Incline_Push-Up", "paths": ["caltracker/red/incline-push-up/0.webp", "caltracker/red/incline-push-up/1.webp"]},
  {"external_id": "Decline_Push-Up", "paths": ["caltracker/red/decline-push-up/0.webp", "caltracker/red/decline-push-up/1.webp"]},
  {"external_id": "Push-Ups_-_Close_Triceps_Position", "paths": ["caltracker/red/push-ups-close-triceps-position/0.webp", "caltracker/red/push-ups-close-triceps-position/1.webp"]},
  {"external_id": "Inverted_Row", "paths": ["caltracker/red/inverted-row/0.webp", "caltracker/red/inverted-row/1.webp"]},
  {"external_id": "Leverage_Iso_Row", "paths": ["caltracker/red/leverage-iso-row/0.webp", "caltracker/red/leverage-iso-row/1.webp"]},
  {"external_id": "Leverage_High_Row", "paths": ["caltracker/red/leverage-high-row/0.webp", "caltracker/red/leverage-high-row/1.webp"]},
  {"external_id": "Leverage_Chest_Press", "paths": ["caltracker/red/leverage-chest-press/0.webp", "caltracker/red/leverage-chest-press/1.webp"]},
  {"external_id": "Decline_Cable_Fly", "paths": ["caltracker/red/decline-cable-fly/0.webp", "caltracker/red/decline-cable-fly/1.webp"]},
  {"external_id": "caltracker:heel-elevated-goblet-squat", "paths": ["caltracker/red/caltracker-heel-elevated-goblet-squat/0.webp", "caltracker/red/caltracker-heel-elevated-goblet-squat/1.webp"]}
]$wave$::jsonb);
end $wave1$;
