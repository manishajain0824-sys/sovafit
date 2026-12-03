-- Cardio and library fields, part 2 of 3: the columns, and the four functions that read or write set targets.
--
-- exercises (library; written only by migrations and the import, coaches have no column grant for these)
--   tracking_type_v2  what newer builds track (cardio, cardio_incline, cardio_level, weight_distance; see
--                     20261202120000). null: tracking_type, as before. tracking_type stays the closest kind older builds
--                     know, so an older phone or web tab keeps showing exactly what it showed.
--   per_side          'leg' or 'side': reps and time are per leg (lunges: "REPS / LEG") or per side. null: neither.
--   default_rows      how many rows the exercise starts with when added (1 for cardio, holds and drills). null: the
--                     app's usual number.
-- workout_sets.target_incline_pct, target_level        the plan's treadmill incline (0-40 %, one decimal) and machine
--                                                       level (0-100, whole)
-- log_sets.target_incline_pct, target_level            their snapshot in a log
-- log_sets.actual_incline_pct, actual_level            what was done
--
-- Every new column is nullable with no default, so adding them rewrites no table and existing rows
-- simply have none. Nothing existing changes: no workout, log or set row is updated here (the library rows get their
-- values in part 3, built-in rows only).
--
-- Older builds and open tabs: they never select the new columns, and their saves have no incline or level key, so
-- save_workout and save_workout_log keep what a set has when the key is missing (as for weightPerSide). A value that
-- isn't a number in range is stored as none rather than refusing the save (the phone treats a refused log save as
-- final and would drop the workout). workout_content_hash includes incline and level only when set, so every
-- existing workout hashes exactly as before and no client copy looks out of date to Live Sync.

-- 1. Columns ------------------------------------------------------------------------------------------------------

alter table public.exercises
  add column tracking_type_v2 public.tracking_type
    constraint exercises_tracking_type_v2_known
      check (tracking_type_v2 in ('cardio', 'cardio_incline', 'cardio_level', 'weight_distance')),
  add column per_side text constraint exercises_per_side_known check (per_side in ('side', 'leg')),
  add column default_rows smallint constraint exercises_default_rows_range check (default_rows between 1 and 10);

comment on column public.exercises.tracking_type_v2 is
  'What newer builds track (cardio, cardio_incline, cardio_level, weight_distance); null = tracking_type. tracking_type stays the closest kind older builds know.';
comment on column public.exercises.per_side is 'Reps and time are per leg (''leg'') or per side (''side''); null = neither.';
comment on column public.exercises.default_rows is 'Rows the exercise starts with when added; null = the app default.';

alter table public.workout_sets
  add column target_incline_pct numeric(3,1) constraint workout_sets_target_incline_pct_range
    check (target_incline_pct between 0 and 40),
  add column target_level smallint constraint workout_sets_target_level_range check (target_level between 0 and 100);

alter table public.log_sets
  add column target_incline_pct numeric(3,1) constraint log_sets_target_incline_pct_range
    check (target_incline_pct between 0 and 40),
  add column actual_incline_pct numeric(3,1) constraint log_sets_actual_incline_pct_range
    check (actual_incline_pct between 0 and 40),
  add column target_level smallint constraint log_sets_target_level_range check (target_level between 0 and 100),
  add column actual_level smallint constraint log_sets_actual_level_range check (actual_level between 0 and 100);

-- 2. Grants: save_workout is security invoker and writes workout_sets through column grants (as for auto_filled).
-- Log sets are written only by the security-definer log save, and exercises only by migrations and the import.
grant insert (target_incline_pct, target_level), update (target_incline_pct, target_level)
  on public.workout_sets to authenticated;

-- 3. save_workout (the 20261123002000 version): writes each set's incline and level. Otherwise unchanged. --------
create or replace function public.save_workout(p_workspace_id uuid, p_doc jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_workout_id uuid := (p_doc ->> 'id')::uuid;
  v_blocks jsonb := coalesce(p_doc -> 'blocks', '[]'::jsonb);
  v_sections jsonb := case when jsonb_typeof(p_doc -> 'sections') = 'array' then p_doc -> 'sections' else '[]'::jsonb end;
  v_section_id uuid;
  v_block jsonb;
  v_block_pos bigint;
  v_block_id uuid;
  v_ex jsonb;
  v_ex_pos bigint;
  v_ex_id uuid;
  v_set jsonb;
  v_set_pos bigint;
  v_set_id uuid;
  v_set_type public.set_type;
  v_incline numeric;
  v_level smallint;
  v_sub jsonb;
  v_sub_pos bigint;
  v_sub_id uuid;
  v_sub_ids uuid[] := '{}';
  v_dup text;
  v_block_ids uuid[] := '{}';
  v_ex_ids uuid[] := '{}';
  v_set_ids uuid[] := '{}';
  -- A doc from before measurements (an old open tab) has no "eachSide": its exercises keep what they had.
  v_has_opts boolean;
  -- A doc from before Weight per side has no "weightPerSide": its exercises keep theirs.
  v_has_wps boolean;
  v_wps boolean;
  v_lib public.tracking_type;
  v_override public.tracking_type;
  v_old record;
  -- Duplicate saves a copy with "rememberChoices": false, so copying a workout doesn't overwrite exercise_prefs.
  v_remember boolean := coalesce((p_doc ->> 'rememberChoices')::boolean, true);
  v_picks boolean;
begin
  if not public.is_coach_of(p_workspace_id) then
    raise exception 'Only a coach of this workspace can save workouts.' using errcode = '42501';
  end if;

  -- Document guards, before any write.
  if jsonb_typeof(v_blocks) <> 'array' or jsonb_array_length(v_blocks) = 0 then
    raise exception 'Add at least one exercise.' using errcode = '23514';
  end if;
  for v_block in select value from jsonb_array_elements(v_blocks) loop
    if v_block ->> 'kind' = 'straight' and coalesce(jsonb_array_length(v_block -> 'exercises'), 0) <> 1 then
      raise exception 'A straight-sets block has exactly one exercise.' using errcode = '23514';
    end if;
    if v_block ->> 'kind' = 'superset' and coalesce(jsonb_array_length(v_block -> 'exercises'), 0) < 2 then
      raise exception 'A superset needs at least two exercises.' using errcode = '23514';
    end if;
    if v_block ->> 'kind' = 'choice'
       and coalesce(jsonb_array_length(v_block -> 'exercises'), 0) not between 2 and 5 then
      raise exception 'A pick-one group needs 2 to 5 exercises.' using errcode = '23514';
    end if;
    if v_block ->> 'sectionId' is not null and not exists (
      select 1 from jsonb_array_elements(v_sections) s where s.value ->> 'id' = v_block ->> 'sectionId'
    ) then
      raise exception 'Unknown section.' using errcode = '23514';
    end if;
    for v_ex in select value from jsonb_array_elements(v_block -> 'exercises') loop
      if coalesce(jsonb_array_length(v_ex -> 'sets'), 0) = 0 then
        raise exception 'Every exercise needs at least one set.' using errcode = '23514';
      end if;
      if v_ex -> 'sets' -> 0 ->> 'setType' = 'drop' then
        raise exception 'A drop set must follow a normal or warm-up set.' using errcode = '23514';
      end if;
      -- Substitutes (a doc saved before them has no "substitutes" key: none).
      if jsonb_typeof(v_ex -> 'substitutes') = 'array' and jsonb_array_length(v_ex -> 'substitutes') > 0 then
        if v_block ->> 'kind' = 'choice' then
          raise exception 'A pick-one group''s exercises can''t have substitutes.' using errcode = '23514';
        end if;
        if jsonb_array_length(v_ex -> 'substitutes') > 3 then
          raise exception 'Use at most 3 substitutes.' using errcode = '23514';
        end if;
        for v_sub in select value from jsonb_array_elements(v_ex -> 'substitutes') loop
          if jsonb_typeof(v_sub -> 'sets') is distinct from 'array'
             or jsonb_array_length(v_sub -> 'sets') not between 1 and 20 then
            raise exception 'Every substitute needs 1 to 20 sets.' using errcode = '23514';
          end if;
          if v_sub -> 'sets' -> 0 ->> 'setType' = 'drop' then
            raise exception 'A drop set must follow a normal or warm-up set.' using errcode = '23514';
          end if;
          if v_sub ->> 'exerciseId' = v_ex ->> 'exerciseId' or (
            select count(*) from jsonb_array_elements(v_ex -> 'substitutes') o
            where o.value ->> 'exerciseId' = v_sub ->> 'exerciseId') > 1 then
            raise exception 'A substitute must be a different exercise.' using errcode = '23514';
          end if;
        end loop;
      end if;
    end loop;
  end loop;

  select ids.id into v_dup
  from (
    select jsonb_path_query(p_doc, '$.blocks[*].id') #>> '{}' as id
    union all select jsonb_path_query(p_doc, '$.blocks[*].exercises[*].id') #>> '{}'
    union all select jsonb_path_query(p_doc, '$.blocks[*].exercises[*].sets[*].id') #>> '{}'
    union all select jsonb_path_query(p_doc, '$.blocks[*].exercises[*].substitutes[*].id') #>> '{}'
    union all select jsonb_path_query(p_doc, '$.blocks[*].exercises[*].substitutes[*].sets[*].id') #>> '{}'
  ) ids
  group by ids.id having count(*) > 1
  limit 1;
  if v_dup is not null then
    raise exception 'Row % appears twice in the workout.', v_dup using errcode = '23514';
  end if;

  -- The workout: a new id becomes a library workout; an existing one keeps its client and date.
  insert into public.workouts (id, workspace_id, name, notes)
  values (v_workout_id, p_workspace_id, btrim(p_doc ->> 'name'), p_doc ->> 'notes')
  on conflict (id) do update set name = excluded.name, notes = excluded.notes
    where public.workouts.workspace_id = excluded.workspace_id;
  if not found then
    raise exception 'Workout % belongs to another workspace.', v_workout_id using errcode = '42501';
  end if;

  for v_block, v_block_pos in select value, ordinality - 1 from jsonb_array_elements(v_blocks) with ordinality loop
    v_block_id := (v_block ->> 'id')::uuid;
    v_block_ids := v_block_ids || v_block_id;
    v_section_id := (v_block ->> 'sectionId')::uuid;

    insert into public.workout_blocks (id, workout_id, position, kind, section_id, section_name)
    values (v_block_id, v_workout_id, v_block_pos, (v_block ->> 'kind')::public.block_kind, v_section_id,
      (select btrim(s.value ->> 'name') from jsonb_array_elements(v_sections) s
        where s.value ->> 'id' = v_block ->> 'sectionId' limit 1))
    on conflict (id) do update set position = excluded.position, kind = excluded.kind,
        section_id = excluded.section_id, section_name = excluded.section_name
      where public.workout_blocks.workout_id = excluded.workout_id
        and (public.workout_blocks.position, public.workout_blocks.kind, public.workout_blocks.section_id,
             public.workout_blocks.section_name)
          is distinct from (excluded.position, excluded.kind, excluded.section_id, excluded.section_name);
    -- Not inserted and not updated: either unchanged here, or the id is another parent's row.
    if not found and not exists (
      select 1 from public.workout_blocks b where b.id = v_block_id and b.workout_id = v_workout_id
    ) then
      raise exception 'Row % belongs to another workout.', v_block_id using errcode = '23514';
    end if;

    for v_ex, v_ex_pos in select value, ordinality - 1 from jsonb_array_elements(v_block -> 'exercises') with ordinality loop
      v_ex_id := (v_ex ->> 'id')::uuid;
      v_ex_ids := v_ex_ids || v_ex_id;
      v_has_opts := v_ex ? 'eachSide';
      v_has_wps := v_ex ? 'weightPerSide';
      v_wps := coalesce(case when jsonb_typeof(v_ex -> 'weightPerSide') = 'boolean' then (v_ex ->> 'weightPerSide')::boolean end,
        false);
      -- Client picks: kept only while no set of the exercise has a value (the shared schema applies the same rule).
      v_picks := coalesce(case when jsonb_typeof(v_ex -> 'clientPicks') = 'boolean' then (v_ex ->> 'clientPicks')::boolean end,
        false) and not exists (
          select 1 from jsonb_array_elements(v_ex -> 'sets') s
          where s.value ->> 'targetRepsMin' is not null or s.value ->> 'targetRepsMax' is not null
            or s.value ->> 'targetWeightKg' is not null or s.value ->> 'targetDurationS' is not null
            or s.value ->> 'targetDistanceM' is not null or coalesce((s.value ->> 'toFailure')::boolean, false));
      -- The doc's trackingType is what this exercise measures here; only a pick that differs from the library
      -- kind is stored (null follows the library). Distance exercises keep their kind, and distance is never a pick.
      select e.tracking_type into v_lib from public.exercises e where e.id = (v_ex ->> 'exerciseId')::uuid;
      v_override := case
        when v_lib is null or v_lib = 'distance' or v_ex ->> 'trackingType' is null
          or v_ex ->> 'trackingType' not in ('weight_reps', 'reps', 'time', 'weight_time', 'weight', 'reps_time',
            'weight_reps_time')
          or v_ex ->> 'trackingType' = v_lib::text then null
        else (v_ex ->> 'trackingType')::public.tracking_type end;
      select we.exercise_id, we.tracking_type, we.each_side, we.weight_per_side into v_old
      from public.workout_exercises we where we.id = v_ex_id and we.block_id = v_block_id;

      insert into public.workout_exercises (id, block_id, position, exercise_id, note, tracking_type, each_side, tempo,
        weight_per_side, client_picks)
      values (v_ex_id, v_block_id, v_ex_pos, (v_ex ->> 'exerciseId')::uuid, v_ex ->> 'note', v_override,
        coalesce((v_ex ->> 'eachSide')::boolean, false), nullif(btrim(v_ex ->> 'tempo'), ''), v_wps, v_picks)
      on conflict (id) do update set position = excluded.position, exercise_id = excluded.exercise_id,
          note = excluded.note, client_picks = excluded.client_picks,
          -- A doc from before measurements keeps the row's, unless it swapped the exercise: the old one's pick
          -- doesn't apply to the new one.
          tracking_type = case when v_has_opts then excluded.tracking_type
            when excluded.exercise_id <> public.workout_exercises.exercise_id then null
            else public.workout_exercises.tracking_type end,
          each_side = case when v_has_opts then excluded.each_side
            when excluded.exercise_id <> public.workout_exercises.exercise_id then false
            else public.workout_exercises.each_side end,
          tempo = case when v_has_opts then excluded.tempo else public.workout_exercises.tempo end,
          weight_per_side = case when v_has_wps then excluded.weight_per_side
            when excluded.exercise_id <> public.workout_exercises.exercise_id then false
            else public.workout_exercises.weight_per_side end
        where public.workout_exercises.block_id = excluded.block_id
          and (public.workout_exercises.position, public.workout_exercises.exercise_id, public.workout_exercises.note)
            is distinct from (excluded.position, excluded.exercise_id, excluded.note)
          or public.workout_exercises.block_id = excluded.block_id and v_has_opts
          and (public.workout_exercises.tracking_type, public.workout_exercises.each_side, public.workout_exercises.tempo)
            is distinct from (excluded.tracking_type, excluded.each_side, excluded.tempo)
          or public.workout_exercises.block_id = excluded.block_id and v_has_wps
          and public.workout_exercises.weight_per_side is distinct from excluded.weight_per_side
          or public.workout_exercises.block_id = excluded.block_id
          and public.workout_exercises.client_picks is distinct from excluded.client_picks;
      if not found and not exists (
        select 1 from public.workout_exercises we where we.id = v_ex_id and we.block_id = v_block_id
      ) then
        raise exception 'Row % belongs to another workout.', v_ex_id using errcode = '23514';
      end if;

      -- Remember the coach's choice for this exercise (measurements, Each side and Weight per side, not tempo) when it
      -- is new here or was just changed, so the next time it is added it starts the same way. A doc without
      -- "weightPerSide" leaves the remembered Weight per side alone.
      if v_remember and v_has_opts and (v_old.exercise_id is null or v_old.exercise_id <> (v_ex ->> 'exerciseId')::uuid
          or (v_old.tracking_type, v_old.each_side) is distinct from
             (v_override, coalesce((v_ex ->> 'eachSide')::boolean, false))
          or v_has_wps and v_old.weight_per_side is distinct from v_wps) then
        insert into public.exercise_prefs (workspace_id, exercise_id, tracking_type, each_side, weight_per_side)
        values (p_workspace_id, (v_ex ->> 'exerciseId')::uuid, v_override, coalesce((v_ex ->> 'eachSide')::boolean, false),
          v_wps)
        on conflict (workspace_id, exercise_id) do update
          set tracking_type = excluded.tracking_type, each_side = excluded.each_side,
            weight_per_side = case when v_has_wps then excluded.weight_per_side
              else public.exercise_prefs.weight_per_side end;
      end if;

      for v_set, v_set_pos in select value, ordinality - 1 from jsonb_array_elements(v_ex -> 'sets') with ordinality loop
        v_set_id := (v_set ->> 'id')::uuid;
        v_set_ids := v_set_ids || v_set_id;
        v_set_type := (v_set ->> 'setType')::public.set_type;
        -- Incline % and machine level (cardio): a doc without the key (a tab opened before them) keeps what the set
        -- has; a value that isn't a number in range is stored as none.
        v_incline := case when v_set ? 'targetInclinePct'
          then case when jsonb_typeof(v_set -> 'targetInclinePct') = 'number' and (v_set -> 'targetInclinePct' #>> '{}')::numeric between 0 and 40
            then round((v_set -> 'targetInclinePct' #>> '{}')::numeric, 1) end
          else (select s.target_incline_pct from public.workout_sets s
                where s.id = v_set_id and s.workout_exercise_id = v_ex_id) end;
        v_level := case when v_set ? 'targetLevel'
          then case when jsonb_typeof(v_set -> 'targetLevel') = 'number' and (v_set -> 'targetLevel' #>> '{}')::numeric between 0 and 100
            then round((v_set -> 'targetLevel' #>> '{}')::numeric)::smallint end
          else (select s.target_level from public.workout_sets s
                where s.id = v_set_id and s.workout_exercise_id = v_ex_id) end;

        insert into public.workout_sets (id, workout_exercise_id, position, set_type, target_reps_min, target_reps_max,
          target_weight_kg, target_duration_s, target_distance_m, to_failure, rest_seconds, note, auto_filled,
          target_incline_pct, target_level)
        values (v_set_id, v_ex_id, v_set_pos, v_set_type,
          (v_set ->> 'targetRepsMin')::smallint, (v_set ->> 'targetRepsMax')::smallint,
          (v_set ->> 'targetWeightKg')::numeric, (v_set ->> 'targetDurationS')::integer,
          (v_set ->> 'targetDistanceM')::numeric, coalesce((v_set ->> 'toFailure')::boolean, false),
          -- Drops have no rest timer (the shared schema applies the same rule).
          case when v_set_type = 'drop' then 0 else coalesce((v_set ->> 'restSeconds')::smallint, 0) end,
          v_set ->> 'note',
          -- Only a later working set follows set 1 (warm-ups and drops never do).
          v_set_type = 'normal' and v_set_pos > 0 and coalesce(
            case when jsonb_typeof(v_set -> 'autoFilled') = 'boolean' then (v_set ->> 'autoFilled')::boolean end, false),
          v_incline, v_level)
        on conflict (id) do update set position = excluded.position, set_type = excluded.set_type,
            target_reps_min = excluded.target_reps_min, target_reps_max = excluded.target_reps_max,
            target_weight_kg = excluded.target_weight_kg, target_duration_s = excluded.target_duration_s,
            target_distance_m = excluded.target_distance_m, to_failure = excluded.to_failure,
            rest_seconds = excluded.rest_seconds, note = excluded.note, auto_filled = excluded.auto_filled,
            target_incline_pct = excluded.target_incline_pct, target_level = excluded.target_level
          where public.workout_sets.workout_exercise_id = excluded.workout_exercise_id
            and (public.workout_sets.position, public.workout_sets.set_type, public.workout_sets.target_reps_min,
                 public.workout_sets.target_reps_max, public.workout_sets.target_weight_kg,
                 public.workout_sets.target_duration_s, public.workout_sets.target_distance_m,
                 public.workout_sets.to_failure, public.workout_sets.rest_seconds, public.workout_sets.note,
                 public.workout_sets.auto_filled, public.workout_sets.target_incline_pct, public.workout_sets.target_level)
              is distinct from (excluded.position, excluded.set_type, excluded.target_reps_min,
                 excluded.target_reps_max, excluded.target_weight_kg, excluded.target_duration_s,
                 excluded.target_distance_m, excluded.to_failure, excluded.rest_seconds, excluded.note,
                 excluded.auto_filled, excluded.target_incline_pct, excluded.target_level);
        if not found and not exists (
          select 1 from public.workout_sets s where s.id = v_set_id and s.workout_exercise_id = v_ex_id
        ) then
          raise exception 'Row % belongs to another workout.', v_set_id using errcode = '23514';
        end if;
      end loop;

      for v_sub, v_sub_pos in select value, ordinality - 1
          from jsonb_array_elements(coalesce(v_ex -> 'substitutes', '[]'::jsonb)) with ordinality loop
        v_sub_id := (v_sub ->> 'id')::uuid;
        v_sub_ids := v_sub_ids || v_sub_id;

        -- The sets are stored as the doc's WorkoutSetDoc array; a drop never has rest (as for workout_sets).
        insert into public.workout_substitutes (id, workout_exercise_id, position, exercise_id, note, sets)
        values (v_sub_id, v_ex_id, v_sub_pos, (v_sub ->> 'exerciseId')::uuid, v_sub ->> 'note',
          (select jsonb_agg(case when s.value ->> 'setType' = 'drop'
                  then jsonb_set(s.value, '{restSeconds}', '0'::jsonb) else s.value end order by s.ordinality)
             from jsonb_array_elements(v_sub -> 'sets') with ordinality s))
        on conflict (id) do update set position = excluded.position, exercise_id = excluded.exercise_id,
            note = excluded.note, sets = excluded.sets
          where public.workout_substitutes.workout_exercise_id = excluded.workout_exercise_id
            and (public.workout_substitutes.position, public.workout_substitutes.exercise_id,
                 public.workout_substitutes.note, public.workout_substitutes.sets)
              is distinct from (excluded.position, excluded.exercise_id, excluded.note, excluded.sets);
        if not found and not exists (
          select 1 from public.workout_substitutes ws where ws.id = v_sub_id and ws.workout_exercise_id = v_ex_id
        ) then
          raise exception 'Row % belongs to another workout.', v_sub_id using errcode = '23514';
        end if;
      end loop;
    end loop;
  end loop;

  -- Rows of this workout that the doc no longer has.
  delete from public.workout_substitutes ws where ws.workout_id = v_workout_id and not (ws.id = any (v_sub_ids));
  delete from public.workout_sets s where s.workout_id = v_workout_id and not (s.id = any (v_set_ids));
  delete from public.workout_exercises we where we.workout_id = v_workout_id and not (we.id = any (v_ex_ids));
  delete from public.workout_blocks b where b.workout_id = v_workout_id and not (b.id = any (v_block_ids));

  return v_workout_id;
end;
$$;

-- 4. copy_workout_children (the 20261123002000 version): copies them (assignment, Live Sync, invite plans, copies).
create or replace function public.copy_workout_children(p_source uuid, p_target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_old_blocks uuid[];
  v_new_blocks uuid[];
  v_old_exercises uuid[];
  v_new_exercises uuid[];
begin
  with m as materialized (
    select b.id as old_id, gen_random_uuid() as new_id from public.workout_blocks b where b.workout_id = p_source
  ), ins as (
    insert into public.workout_blocks (id, workout_id, position, kind, section_id, section_name)
    select m.new_id, p_target, b.position, b.kind, b.section_id, b.section_name
    from m join public.workout_blocks b on b.id = m.old_id
  )
  select coalesce(array_agg(m.old_id), '{}'), coalesce(array_agg(m.new_id), '{}')
  into v_old_blocks, v_new_blocks from m;

  with bm as (
    select * from unnest(v_old_blocks, v_new_blocks) as t(old_id, new_id)
  ), m as materialized (
    select e.id as old_id, gen_random_uuid() as new_id, bm.new_id as new_block_id
    from public.workout_exercises e join bm on bm.old_id = e.block_id
  ), ins as (
    insert into public.workout_exercises (id, block_id, position, exercise_id, note, tracking_type, each_side, tempo,
      weight_per_side, client_picks)
    select m.new_id, m.new_block_id, e.position, e.exercise_id, e.note, e.tracking_type, e.each_side, e.tempo,
      e.weight_per_side, e.client_picks
    from m join public.workout_exercises e on e.id = m.old_id
  )
  select coalesce(array_agg(m.old_id), '{}'), coalesce(array_agg(m.new_id), '{}')
  into v_old_exercises, v_new_exercises from m;

  -- Substitutes, with new ids for their sets too.
  insert into public.workout_substitutes (id, workout_exercise_id, position, exercise_id, note, sets)
  select gen_random_uuid(), em.new_id, ws.position, ws.exercise_id, ws.note,
    (select jsonb_agg(jsonb_set(x.value, '{id}', to_jsonb(gen_random_uuid())) order by x.ordinality)
       from jsonb_array_elements(ws.sets) with ordinality x)
  from unnest(v_old_exercises, v_new_exercises) as em(old_id, new_id)
  join public.workout_substitutes ws on ws.workout_exercise_id = em.old_id;

  insert into public.workout_sets (id, workout_exercise_id, position, set_type, target_reps_min, target_reps_max,
    target_weight_kg, target_duration_s, target_distance_m, to_failure, rest_seconds, note, auto_filled,
    target_incline_pct, target_level)
  select gen_random_uuid(), em.new_id, s.position, s.set_type, s.target_reps_min, s.target_reps_max,
    s.target_weight_kg, s.target_duration_s, s.target_distance_m, s.to_failure, s.rest_seconds, s.note, s.auto_filled,
    s.target_incline_pct, s.target_level
  from unnest(v_old_exercises, v_new_exercises) as em(old_id, new_id)
  join public.workout_sets s on s.workout_exercise_id = em.old_id;
end;
$$;

-- 5. workout_content_hash (the 20261121007000 version): includes them only when set, so every existing workout
-- hashes as before and no client copy looks out of date. -----------------------------------------------------------
create or replace function public.workout_content_hash(p_workout uuid) returns text
language sql stable security definer set search_path = '' as $$
  select md5(jsonb_build_array(w.name, w.notes, (
    select coalesce(jsonb_agg(jsonb_build_array(b.position, b.kind, b.section_id, b.section_name, (
      select coalesce(jsonb_agg(jsonb_build_array(e.position, e.exercise_id, e.note, (
        select coalesce(jsonb_agg(jsonb_build_array(s.position, s.set_type, s.target_reps_min, s.target_reps_max,
          s.target_weight_kg, s.target_duration_s, s.target_distance_m, s.to_failure, s.rest_seconds, s.note)
          -- Incline and level only when set, so a workout without them hashes as it did before.
          || case when s.target_incline_pct is not null or s.target_level is not null
               then jsonb_build_array(s.target_incline_pct, s.target_level) else '[]'::jsonb end
          order by s.position), '[]'::jsonb)
        from public.workout_sets s where s.workout_exercise_id = e.id
      ), (
        select coalesce(jsonb_agg(jsonb_build_array(x.position, x.exercise_id, x.note, x.sets) order by x.position),
          '[]'::jsonb)
        from public.workout_substitutes x where x.workout_exercise_id = e.id
      -- Measurements, Each side and Tempo, only when set: a workout without them hashes as it did before, so
      -- existing client copies don't look out of date.
      ) || case when e.tracking_type is not null or e.each_side or e.tempo is not null
           then jsonb_build_array(e.tracking_type, e.each_side, e.tempo) else '[]'::jsonb end
      -- Weight per side, only when on, for the same reason.
      || case when e.weight_per_side then jsonb_build_array('weight_per_side') else '[]'::jsonb end
      ) order by e.position), '[]'::jsonb)
      from public.workout_exercises e where e.block_id = b.id
    )) order by b.position), '[]'::jsonb)
    from public.workout_blocks b where b.workout_id = w.id
  ))::text)
  from public.workouts w where w.id = p_workout;
$$;

revoke execute on function public.workout_content_hash(uuid) from public, anon, authenticated;

-- 6. private.save_workout_log_tree_as (the 20261125100000 body, renamed by 20261129100000): stores each log set's
-- planned and done incline and level. Otherwise unchanged; the save_workout_log_as wrapper around it is untouched. --
create or replace function private.save_workout_log_tree_as(p_doc jsonb, p_client uuid, p_logger uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := p_client; -- the log's client (the caller for a client save)
  v_log_id uuid := (p_doc ->> 'id')::uuid;
  v_revision integer := (p_doc ->> 'revision')::integer;
  v_status public.log_status := (p_doc ->> 'status')::public.log_status;
  v_doc_workout_id uuid := (p_doc ->> 'workoutId')::uuid;
  v_blocks jsonb := coalesce(p_doc -> 'blocks', '[]'::jsonb);
  v_sections jsonb := case when jsonb_typeof(p_doc -> 'sections') = 'array' then p_doc -> 'sections' else '[]'::jsonb end;
  v_section_id uuid;
  v_log public.workout_logs%rowtype;
  v_exists boolean;
  v_plan public.workouts%rowtype;
  v_workout_id uuid;
  v_workspace_id uuid;
  v_workspaces uuid[];
  v_finished_at timestamptz;
  v_auto_finished boolean;
  v_block jsonb;
  v_block_pos bigint;
  v_block_id uuid;
  v_ex jsonb;
  v_ex_pos bigint;
  v_ex_id uuid;
  v_set jsonb;
  v_set_pos bigint;
  v_set_id uuid;
  v_set_type public.set_type;
  v_t_incline numeric;
  v_a_incline numeric;
  v_t_level smallint;
  v_a_level smallint;
  v_rest smallint;
  v_to_failure boolean;
  v_bad text;
  v_block_ids uuid[];
  v_ex_ids uuid[];
  v_set_ids uuid[];
  v_final_save boolean := false;
  -- A log from an older build has no "eachSide": its exercises keep what they had.
  v_has_opts boolean;
  -- A log from a build before Weight per side has no "weightPerSide": its exercises keep theirs.
  v_has_wps boolean;
  -- A log from a build before Undo of a swap has no "swappedFrom": its exercises keep theirs.
  v_has_sf boolean;
  v_sf jsonb;
  v_lib public.tracking_type;
  v_override public.tracking_type;
begin
  if v_uid is null or p_logger is null then
    raise exception 'Sign in to save a workout.' using errcode = '42501';
  end if;
  if v_log_id is null or v_revision is null or v_status is null or jsonb_typeof(v_blocks) <> 'array' then
    raise exception 'A workout log needs an id, a status, a revision and blocks.' using errcode = '22023';
  end if;

  -- One save per log id at a time (two quick saves of a brand-new log would otherwise both insert).
  perform pg_advisory_xact_lock(hashtextextended('save_workout_log:' || v_log_id::text, 0));

  select * into v_log from public.workout_logs l where l.id = v_log_id for update;
  v_exists := found;
  if v_exists and v_log.client_id <> v_uid then
    raise exception 'This workout belongs to someone else.' using errcode = '42501';
  end if;

  if v_doc_workout_id is not null then
    select * into v_plan from public.workouts w where w.id = v_doc_workout_id;
    if found then
      if v_plan.client_id is distinct from v_uid then
        raise exception 'This workout is not planned for you.' using errcode = '42501';
      end if;
      v_workout_id := v_plan.id;
    end if;
  end if;

  if v_exists then
    v_workspace_id := v_log.workspace_id;
    if v_workout_id is not null and v_plan.workspace_id <> v_workspace_id then
      raise exception 'This workout is not planned for you.' using errcode = '42501';
    end if;
  elsif v_workout_id is not null then
    v_workspace_id := v_plan.workspace_id;
  else
    select array_agg(m.workspace_id) into v_workspaces
    from public.workspace_members m where m.user_id = v_uid and m.role = 'client'
      -- A coach's unplanned log goes in the workspace they coach the client in.
      and (p_logger = v_uid or exists (select 1 from public.workspace_members c
        where c.workspace_id = m.workspace_id and c.user_id = p_logger and c.role in ('owner', 'staff')));
    if coalesce(cardinality(v_workspaces), 0) = 0 and p_logger <> v_uid then
      raise exception 'Only a coach of this client can log their workout.' using errcode = '42501';
    end if;
    if coalesce(cardinality(v_workspaces), 0) = 0 then
      raise exception 'Only a current client of this coach can save workouts.'
        using errcode = '42501', hint = 'not_a_client';
    end if;
    if cardinality(v_workspaces) <> 1 then
      raise exception 'You need exactly one coach to log a workout without a plan.' using errcode = '42501';
    end if;
    v_workspace_id := v_workspaces[1];
  end if;

  -- A coach logs only for a client of a workspace they coach. Checked before the client check, so another
  -- workspace's coach (or another client) gets the plain refusal, never the removed-client hint.
  if p_logger <> v_uid and not exists (select 1 from public.workspace_members c
      where c.workspace_id = v_workspace_id and c.user_id = p_logger and c.role in ('owner', 'staff')) then
    raise exception 'Only a coach of this client can log their workout.' using errcode = '42501';
  end if;

  if not public.is_client_in(v_workspace_id, v_uid) then
    raise exception 'Only a current client of this coach can save workouts.'
      using errcode = '42501', hint = 'not_a_client';
  end if;

  if v_revision < 1 then
    raise exception 'Revision must be at least 1.' using errcode = '23514';
  end if;

  -- Single active logger: only the person logging a workout changes it (take_over_workout_log,
  -- hand_back_workout_log and reclaim_workout_log move it). Not an error, like a stale save: the other side
  -- adopts the server copy and never pushes its own (loggedByOther). A log whose logger's account was deleted
  -- (logged_by null) stays the client's.
  if v_exists and coalesce(v_log.logged_by, v_log.client_id) <> p_logger then
    -- The final save of whoever logged it just before a take over (sets ticked on the phone, not yet uploaded):
    -- applied once, while the log is still in progress and the new holder has saved nothing since the take over
    -- (their first save clears taken_over_from). Nothing the new holder did can be lost, and the answer still says
    -- loggedByOther, so the phone then shows the coach's copy. A finish or discard is not a final save.
    if not (coalesce(v_log.taken_over_from = p_logger, false) and v_log.status = 'in_progress' and v_status = 'in_progress'
        and v_revision > v_log.revision) then
      return jsonb_build_object('applied', false, 'revision', v_log.revision, 'status', v_log.status,
        'loggedByOther', true);
    end if;
    v_final_save := true;
    -- Stored 1000 above the take over's revision (as hand back and reclaim do): the coach's page counts its own
    -- revisions up from the take over's, so without the jump a coach save could rank above this one and replace the
    -- whole log, dropping the client's sets. With it, the coach's next save is stale: the page reloads this copy and
    -- re-applies its own edits on top.
    v_revision := greatest(v_revision, v_log.revision + 1000);
  end if;

  -- A coach starts a session only for today's workout or a missed one, never a later day's (the client's today,
  -- the same day Live Sync uses: public.client_today).
  if not v_exists and p_logger <> v_uid and v_workout_id is not null and v_plan.scheduled_on is not null
      and v_plan.scheduled_on > public.client_today(v_uid, v_workspace_id) then
    raise exception 'This workout is on a later day. Log it on the day.' using errcode = '22023', hint = 'future_workout';
  end if;

  -- Stale, repeated or locked: keep the server copy and tell the phone to adopt it.
  if v_exists and (
    v_revision <= v_log.revision
    or not (
      v_log.status = 'in_progress'
      or (v_log.auto_finished and v_log.corrected_at is null)
    )
  ) then
    return jsonb_build_object('applied', false, 'revision', v_log.revision, 'status', v_log.status);
  end if;

  -- Document guards, before any write. Messages match WorkoutLogDoc / WorkoutDoc in packages/shared.
  if v_status = 'completed'
     and not jsonb_path_exists(v_blocks, '$[*].exercises[*].sets[*] ? (@.completedAt != null)') then
    raise exception 'Complete at least one set to finish.' using errcode = '23514';
  end if;
  for v_block in select value from jsonb_array_elements(v_blocks) loop
    if v_block ->> 'kind' = 'superset' and coalesce(jsonb_array_length(v_block -> 'exercises'), 0) < 2 then
      raise exception 'A superset needs at least two exercises.' using errcode = '23514';
    end if;
    if v_block ->> 'sectionId' is not null and not exists (
      select 1 from jsonb_array_elements(v_sections) s where s.value ->> 'id' = v_block ->> 'sectionId'
    ) then
      raise exception 'Unknown section.' using errcode = '23514';
    end if;
    if v_block ->> 'kind' = 'choice'
       and coalesce(jsonb_array_length(v_block -> 'exercises'), 0) not between 2 and 5 then
      raise exception 'A pick-one group needs 2 to 5 exercises.' using errcode = '23514';
    end if;
    if v_block ->> 'pickedExerciseId' is not null then
      if v_block ->> 'kind' is distinct from 'choice' then
        raise exception 'Only a pick-one group can have a pick.' using errcode = '23514';
      end if;
      if not jsonb_path_exists(v_block, '$.exercises[*] ? (@.id == $p)',
          jsonb_build_object('p', v_block ->> 'pickedExerciseId')) then
        raise exception 'The pick must be one of the group''s exercises.' using errcode = '23514';
      end if;
    end if;
    -- Only the picked option may have done sets, so everything that counts done sets ignores the others.
    if v_block ->> 'kind' = 'choice' and jsonb_path_exists(v_block,
        '$.exercises[*] ? (@.id != $p || $p == null).sets[*] ? (@.completedAt != null)',
        jsonb_build_object('p', v_block -> 'pickedExerciseId')) then
      raise exception 'Only the picked option can have done sets.' using errcode = '23514';
    end if;
    for v_ex in select value from jsonb_array_elements(coalesce(v_block -> 'exercises', '[]'::jsonb)) loop
      if coalesce(jsonb_array_length(v_ex -> 'sets'), 0) = 0 then
        raise exception 'Every exercise needs at least one set.' using errcode = '23514';
      end if;
      -- Substitutes: the exercise's own fields and sets are the option being done; the options are a planned
      -- snapshot. A log saved before substitutes has neither key.
      if v_ex ? 'substituteOptions' and jsonb_typeof(v_ex -> 'substituteOptions') is distinct from 'array'
         or coalesce(jsonb_array_length(case when jsonb_typeof(v_ex -> 'substituteOptions') = 'array'
              then v_ex -> 'substituteOptions' end), 0) > 4 then
        raise exception 'An exercise has at most 4 substitute options.' using errcode = '23514';
      end if;
      if v_ex ->> 'substituteId' is not null and not jsonb_path_exists(v_ex,
          '$.substituteOptions[*] ? (@.substituteId == $p)', jsonb_build_object('p', v_ex ->> 'substituteId')) then
        raise exception 'The substitute must be one of the options.' using errcode = '23514';
      end if;
      if jsonb_path_exists(v_ex, '$.substituteOptions[*].sets[*] ? (@.completedAt != null)') then
        raise exception 'Only the exercise being done can have done sets.' using errcode = '23514';
      end if;
      -- The shape of LogSubstituteOption, so the coach's page and the phone can always read the options back.
      if jsonb_typeof(v_ex -> 'substituteOptions') = 'array' and exists (
        select 1 from jsonb_array_elements(v_ex -> 'substituteOptions') o(v)
        where not (
          jsonb_typeof(o.v) = 'object'
          and (o.v -> 'substituteId' = 'null'::jsonb or (jsonb_typeof(o.v -> 'substituteId') = 'string'
            and public.uuid_text_ok(o.v ->> 'substituteId')))
          and jsonb_typeof(o.v -> 'exerciseId') = 'string'
          and public.uuid_text_ok(o.v ->> 'exerciseId')
          and jsonb_typeof(o.v -> 'exerciseName') = 'string'
          and o.v ->> 'trackingType' in (select t::text from unnest(enum_range(null::public.tracking_type)) t)
          and (o.v -> 'note' is null or o.v -> 'note' = 'null'::jsonb
            or (jsonb_typeof(o.v -> 'note') = 'string' and char_length(o.v ->> 'note') <= 500))
          and jsonb_typeof(o.v -> 'sets') = 'array' and jsonb_array_length(o.v -> 'sets') between 1 and 30
          and not exists (select 1 from jsonb_array_elements(o.v -> 'sets') s(v)
            where jsonb_typeof(s.v) <> 'object' or coalesce(s.v ->> 'setType', '') not in ('normal', 'warmup', 'drop')
              or jsonb_typeof(s.v -> 'target') <> 'object')
        )
      ) then
        raise exception 'A substitute option is not valid.' using errcode = '23514';
      end if;
      if v_ex -> 'sets' -> 0 ->> 'setType' = 'drop' then
        raise exception 'A drop set must follow a normal or warm-up set.' using errcode = '23514';
      end if;
      for v_set in select value from jsonb_array_elements(v_ex -> 'sets') loop
        if v_set ->> 'setType' = 'drop' and coalesce((v_set -> 'target' ->> 'restSeconds')::integer, 0) <> 0 then
          raise exception 'A drop set has no rest.' using errcode = '23514';
        end if;
        if coalesce((v_set -> 'target' ->> 'toFailure')::boolean, false) and v_set ->> 'setType' = 'warmup' then
          raise exception 'A warm-up can''t be "to failure".' using errcode = '23514';
        end if;
      end loop;
    end loop;
  end loop;

  select coalesce(array_agg(x #>> '{}'), '{}')::uuid[] into v_block_ids from jsonb_path_query(v_blocks, '$[*].id') x;
  select coalesce(array_agg(x #>> '{}'), '{}')::uuid[] into v_ex_ids from jsonb_path_query(v_blocks, '$[*].exercises[*].id') x;
  select coalesce(array_agg(x #>> '{}'), '{}')::uuid[] into v_set_ids
  from jsonb_path_query(v_blocks, '$[*].exercises[*].sets[*].id') x;

  select ids.id::text into v_bad
  from (select unnest(v_block_ids) as id union all select unnest(v_ex_ids) union all select unnest(v_set_ids)) ids
  group by ids.id having count(*) > 1 limit 1;
  if v_bad is not null then
    raise exception 'Row % appears twice in the log.', v_bad using errcode = '23514';
  end if;

  -- No id may name another log's row.
  select x.id::text into v_bad from (
    select b.id from public.log_blocks b where b.id = any (v_block_ids) and b.log_id <> v_log_id
    union all select e.id from public.log_exercises e where e.id = any (v_ex_ids) and e.log_id <> v_log_id
    union all select s.id from public.log_sets s where s.id = any (v_set_ids) and s.log_id <> v_log_id
  ) x limit 1;
  if v_bad is not null then
    raise exception 'Row % belongs to another log.', v_bad using errcode = '23514';
  end if;

  select x.ex into v_bad from (
    select jsonb_path_query(v_blocks, '$[*].exercises[*].exerciseId') #>> '{}' as ex
    union select jsonb_path_query(v_blocks, '$[*].exercises[*].swappedFromExerciseId ? (@ != null)') #>> '{}'
  ) x where not public.exercise_usable_in(x.ex::uuid, v_workspace_id) limit 1;
  if v_bad is not null then
    raise exception 'Exercise % is not available in this workspace.', v_bad using errcode = '42501';
  end if;

  -- The log row. Completed always has finished_at (a table check), even when the doc left it out.
  v_finished_at := (p_doc ->> 'finishedAt')::timestamptz;
  if v_status = 'completed' then
    v_finished_at := coalesce(v_finished_at, now());
  end if;
  if v_status <> 'in_progress' and (not v_exists or v_log.status = 'in_progress' or v_log.auto_finished) then
    v_auto_finished := coalesce((p_doc ->> 'autoFinished')::boolean, false);
  elsif v_exists then
    v_auto_finished := v_log.auto_finished;
  else
    v_auto_finished := false;
  end if;

  if v_exists then
    -- workout_id, started_at and the owner columns stay as first saved.
    update public.workout_logs l set
      name = btrim(p_doc ->> 'name'),
      status = v_status,
      finished_at = v_finished_at,
      -- A final save keeps the take over's time: the coach's 20 minutes count from then.
      last_activity_at = case when v_final_save then v_log.last_activity_at when p_logger <> v_uid then now()
        else least(coalesce((p_doc ->> 'lastActivityAt')::timestamptz, now()), now()) end,
      taken_over_from = null,
      auto_finished = v_auto_finished,
      revision = v_revision,
      notes = p_doc ->> 'notes'
    where l.id = v_log_id;
  else
    insert into public.workout_logs (id, workspace_id, client_id, workout_id, name, status, started_at, finished_at,
      last_activity_at, auto_finished, logged_by, revision, notes)
    values (v_log_id, v_workspace_id, v_uid, v_workout_id, btrim(p_doc ->> 'name'), v_status,
      coalesce((p_doc ->> 'startedAt')::timestamptz, now()), v_finished_at,
      case when p_logger <> v_uid then now()
        else least(coalesce((p_doc ->> 'lastActivityAt')::timestamptz, now()), now()) end,
      v_auto_finished, p_logger, v_revision, p_doc ->> 'notes');
  end if;

  -- The tree. Owner columns come from inherit_log_owner; each update is guarded to rows of this log.
  for v_block, v_block_pos in select value, ordinality - 1 from jsonb_array_elements(v_blocks) with ordinality loop
    v_block_id := (v_block ->> 'id')::uuid;
    v_section_id := (v_block ->> 'sectionId')::uuid;

    insert into public.log_blocks (id, log_id, position, kind, section_id, section_name, picked_exercise_id)
    values (v_block_id, v_log_id, v_block_pos, (v_block ->> 'kind')::public.block_kind, v_section_id,
      (select btrim(s.value ->> 'name') from jsonb_array_elements(v_sections) s
        where s.value ->> 'id' = v_block ->> 'sectionId' limit 1),
      (v_block ->> 'pickedExerciseId')::uuid)
    on conflict (id) do update set position = excluded.position, kind = excluded.kind,
        section_id = excluded.section_id, section_name = excluded.section_name,
        picked_exercise_id = excluded.picked_exercise_id
      where public.log_blocks.log_id = excluded.log_id
        and (public.log_blocks.position, public.log_blocks.kind, public.log_blocks.section_id,
             public.log_blocks.section_name, public.log_blocks.picked_exercise_id)
          is distinct from (excluded.position, excluded.kind, excluded.section_id, excluded.section_name,
             excluded.picked_exercise_id);
    if not found and not exists (select 1 from public.log_blocks b where b.id = v_block_id and b.log_id = v_log_id) then
      raise exception 'Row % belongs to another log.', v_block_id using errcode = '23514';
    end if;

    for v_ex, v_ex_pos in select value, ordinality - 1 from jsonb_array_elements(v_block -> 'exercises') with ordinality loop
      v_ex_id := (v_ex ->> 'id')::uuid;
      v_has_opts := v_ex ? 'eachSide';
      v_has_wps := v_ex ? 'weightPerSide';
      v_has_sf := v_ex ? 'swappedFrom';
      v_sf := case when jsonb_typeof(v_ex -> 'swappedFrom') = 'object' and octet_length((v_ex -> 'swappedFrom')::text) <= 65536
        then v_ex -> 'swappedFrom' end;
      -- What the plan measured, when it differs from the exercise's library kind (null follows the library).
      select e.tracking_type into v_lib from public.exercises e where e.id = (v_ex ->> 'exerciseId')::uuid;
      v_override := case
        when v_lib is null or v_lib = 'distance' or v_ex ->> 'trackingType' is null
          or v_ex ->> 'trackingType' not in ('weight_reps', 'reps', 'time', 'weight_time', 'weight', 'reps_time',
            'weight_reps_time')
          or v_ex ->> 'trackingType' = v_lib::text then null
        else (v_ex ->> 'trackingType')::public.tracking_type end;

      -- Moved to another block of this log: re-insert it there (its sets follow below).
      delete from public.log_exercises e where e.id = v_ex_id and e.log_id = v_log_id and e.block_id <> v_block_id;

      insert into public.log_exercises (id, block_id, position, exercise_id, planned_workout_exercise_id,
        swapped_from_exercise_id, note, tracking_type, each_side, tempo, substitute_id, substitute_options, weight_per_side,
        swapped_from)
      values (v_ex_id, v_block_id, v_ex_pos, (v_ex ->> 'exerciseId')::uuid,
        (v_ex ->> 'plannedWorkoutExerciseId')::uuid, (v_ex ->> 'swappedFromExerciseId')::uuid, v_ex ->> 'note',
        v_override, coalesce(case when jsonb_typeof(v_ex -> 'eachSide') = 'boolean' then (v_ex ->> 'eachSide')::boolean end, false),
        -- A tempo that isn't valid is dropped rather than refusing the save (the phone would drop the workout).
        case when v_ex ->> 'tempo' ~ '^[0-9X]-[0-9X]-[0-9X]-[0-9X]$' then v_ex ->> 'tempo' end,
        (v_ex ->> 'substituteId')::uuid,
        -- Only the exercise actually done must be usable. An option whose exercise is not (say the coach deleted
        -- that custom exercise mid-workout) is left out rather than refusing the save, which the phone would treat
        -- as final and drop the workout.
        (select coalesce(jsonb_agg(o.value order by o.ordinality), '[]'::jsonb)
           from jsonb_array_elements(coalesce(v_ex -> 'substituteOptions', '[]'::jsonb)) with ordinality o
           where public.exercise_usable_in((o.value ->> 'exerciseId')::uuid, v_workspace_id)),
        case when v_has_wps
          then coalesce(case when jsonb_typeof(v_ex -> 'weightPerSide') = 'boolean' then (v_ex ->> 'weightPerSide')::boolean end,
            false)
          -- A build from before Weight per side doesn't send it: take the plan's, so the coach still sees "/ side".
          -- Only while the exercise is the planned one itself (a swap or substitute never inherits it), and only from
          -- this workspace's plan.
          else coalesce((select we.weight_per_side from public.workout_exercises we
            where we.id = (v_ex ->> 'plannedWorkoutExerciseId')::uuid and we.exercise_id = (v_ex ->> 'exerciseId')::uuid
              and we.workspace_id = v_workspace_id), false) end,
        v_sf)
      on conflict (id) do update set position = excluded.position, exercise_id = excluded.exercise_id,
          planned_workout_exercise_id = excluded.planned_workout_exercise_id,
          swapped_from_exercise_id = excluded.swapped_from_exercise_id, note = excluded.note,
          substitute_id = excluded.substitute_id, substitute_options = excluded.substitute_options,
          tracking_type = case when v_has_opts then excluded.tracking_type else public.log_exercises.tracking_type end,
          each_side = case when v_has_opts then excluded.each_side else public.log_exercises.each_side end,
          tempo = case when v_has_opts then excluded.tempo else public.log_exercises.tempo end,
          -- Without the key: a swap or substitute on an older build (another exercise) takes the plan's value worked out
          -- above (false unless it is the planned exercise again) rather than keeping "/ side" on the wrong exercise.
          weight_per_side = case when v_has_wps then excluded.weight_per_side
            when excluded.exercise_id <> public.log_exercises.exercise_id then excluded.weight_per_side
            else public.log_exercises.weight_per_side end,
          swapped_from = case when v_has_sf then excluded.swapped_from else public.log_exercises.swapped_from end
        where public.log_exercises.log_id = excluded.log_id
          and ((public.log_exercises.position, public.log_exercises.exercise_id,
               public.log_exercises.planned_workout_exercise_id, public.log_exercises.swapped_from_exercise_id,
               public.log_exercises.note, public.log_exercises.substitute_id, public.log_exercises.substitute_options)
            is distinct from (excluded.position, excluded.exercise_id, excluded.planned_workout_exercise_id,
               excluded.swapped_from_exercise_id, excluded.note, excluded.substitute_id, excluded.substitute_options)
            or v_has_opts and (public.log_exercises.tracking_type, public.log_exercises.each_side, public.log_exercises.tempo)
              is distinct from (excluded.tracking_type, excluded.each_side, excluded.tempo)
            or v_has_wps and public.log_exercises.weight_per_side is distinct from excluded.weight_per_side
            or v_has_sf and public.log_exercises.swapped_from is distinct from excluded.swapped_from);
      if not found and not exists (
        select 1 from public.log_exercises e where e.id = v_ex_id and e.log_id = v_log_id and e.block_id = v_block_id
      ) then
        raise exception 'Row % belongs to another log.', v_ex_id using errcode = '23514';
      end if;

      for v_set, v_set_pos in select value, ordinality - 1 from jsonb_array_elements(v_ex -> 'sets') with ordinality loop
        v_set_id := (v_set ->> 'id')::uuid;
        v_set_type := (v_set ->> 'setType')::public.set_type;
        v_rest := (v_set -> 'target' ->> 'restSeconds')::smallint;
        v_to_failure := coalesce((v_set -> 'target' ->> 'toFailure')::boolean, false);
        -- Incline % and machine level (cardio), planned and done. A save without the key (every build before them)
        -- keeps what the set has; a value that isn't a number in range is stored as none, never a refused save (the
        -- phone treats a refusal as final and would drop the workout).
        v_t_incline := case when jsonb_typeof(v_set -> 'target') = 'object' and v_set -> 'target' ? 'inclinePct'
          then case when jsonb_typeof(v_set -> 'target' -> 'inclinePct') = 'number' and (v_set -> 'target' -> 'inclinePct' #>> '{}')::numeric between 0 and 40
            then round((v_set -> 'target' -> 'inclinePct' #>> '{}')::numeric, 1) end
          else (select s.target_incline_pct from public.log_sets s where s.id = v_set_id and s.log_id = v_log_id) end;
        v_a_incline := case when v_set ? 'actualInclinePct'
          then case when jsonb_typeof(v_set -> 'actualInclinePct') = 'number' and (v_set -> 'actualInclinePct' #>> '{}')::numeric between 0 and 40
            then round((v_set -> 'actualInclinePct' #>> '{}')::numeric, 1) end
          else (select s.actual_incline_pct from public.log_sets s where s.id = v_set_id and s.log_id = v_log_id) end;
        v_t_level := case when jsonb_typeof(v_set -> 'target') = 'object' and v_set -> 'target' ? 'level'
          then case when jsonb_typeof(v_set -> 'target' -> 'level') = 'number' and (v_set -> 'target' -> 'level' #>> '{}')::numeric between 0 and 100
            then round((v_set -> 'target' -> 'level' #>> '{}')::numeric)::smallint end
          else (select s.target_level from public.log_sets s where s.id = v_set_id and s.log_id = v_log_id) end;
        v_a_level := case when v_set ? 'actualLevel'
          then case when jsonb_typeof(v_set -> 'actualLevel') = 'number' and (v_set -> 'actualLevel' #>> '{}')::numeric between 0 and 100
            then round((v_set -> 'actualLevel' #>> '{}')::numeric)::smallint end
          else (select s.actual_level from public.log_sets s where s.id = v_set_id and s.log_id = v_log_id) end;

        delete from public.log_sets s where s.id = v_set_id and s.log_id = v_log_id and s.log_exercise_id <> v_ex_id;

        insert into public.log_sets (id, log_exercise_id, position, set_type, target_reps_min, target_reps_max,
          target_weight_kg, target_duration_s, target_distance_m, to_failure, rest_seconds,
          actual_reps, actual_weight_kg, actual_duration_s, actual_distance_m, completed_at,
          target_incline_pct, actual_incline_pct, target_level, actual_level)
        values (v_set_id, v_ex_id, v_set_pos, v_set_type,
          (v_set -> 'target' ->> 'repsMin')::smallint, (v_set -> 'target' ->> 'repsMax')::smallint,
          (v_set -> 'target' ->> 'weightKg')::numeric, (v_set -> 'target' ->> 'durationS')::integer,
          (v_set -> 'target' ->> 'distanceM')::numeric, v_to_failure, v_rest,
          (v_set ->> 'actualReps')::smallint, (v_set ->> 'actualWeightKg')::numeric,
          (v_set ->> 'actualDurationS')::integer, (v_set ->> 'actualDistanceM')::numeric,
          (v_set ->> 'completedAt')::timestamptz, v_t_incline, v_a_incline, v_t_level, v_a_level)
        on conflict (id) do update set position = excluded.position, set_type = excluded.set_type,
            target_reps_min = excluded.target_reps_min, target_reps_max = excluded.target_reps_max,
            target_weight_kg = excluded.target_weight_kg, target_duration_s = excluded.target_duration_s,
            target_distance_m = excluded.target_distance_m, to_failure = excluded.to_failure,
            rest_seconds = excluded.rest_seconds, actual_reps = excluded.actual_reps,
            actual_weight_kg = excluded.actual_weight_kg, actual_duration_s = excluded.actual_duration_s,
            actual_distance_m = excluded.actual_distance_m, completed_at = excluded.completed_at,
            target_incline_pct = excluded.target_incline_pct, actual_incline_pct = excluded.actual_incline_pct,
            target_level = excluded.target_level, actual_level = excluded.actual_level
          where public.log_sets.log_id = excluded.log_id
            and (public.log_sets.position, public.log_sets.set_type, public.log_sets.target_reps_min,
                 public.log_sets.target_reps_max, public.log_sets.target_weight_kg, public.log_sets.target_duration_s,
                 public.log_sets.target_distance_m, public.log_sets.to_failure, public.log_sets.rest_seconds,
                 public.log_sets.actual_reps, public.log_sets.actual_weight_kg, public.log_sets.actual_duration_s,
                 public.log_sets.actual_distance_m, public.log_sets.completed_at, public.log_sets.target_incline_pct,
                 public.log_sets.actual_incline_pct, public.log_sets.target_level, public.log_sets.actual_level)
              is distinct from (excluded.position, excluded.set_type, excluded.target_reps_min,
                 excluded.target_reps_max, excluded.target_weight_kg, excluded.target_duration_s,
                 excluded.target_distance_m, excluded.to_failure, excluded.rest_seconds, excluded.actual_reps,
                 excluded.actual_weight_kg, excluded.actual_duration_s, excluded.actual_distance_m,
                 excluded.completed_at, excluded.target_incline_pct, excluded.actual_incline_pct, excluded.target_level,
                 excluded.actual_level);
        if not found and not exists (
          select 1 from public.log_sets s where s.id = v_set_id and s.log_id = v_log_id and s.log_exercise_id = v_ex_id
        ) then
          raise exception 'Row % belongs to another log.', v_set_id using errcode = '23514';
        end if;
      end loop;
    end loop;
  end loop;

  -- Rows of this log that the doc no longer has.
  delete from public.log_sets s where s.log_id = v_log_id and not (s.id = any (v_set_ids));
  delete from public.log_exercises e where e.log_id = v_log_id and not (e.id = any (v_ex_ids));
  delete from public.log_blocks b where b.log_id = v_log_id and not (b.id = any (v_block_ids));

  if v_final_save then
    return jsonb_build_object('applied', true, 'revision', v_revision, 'status', v_status, 'loggedByOther', true);
  end if;
  return jsonb_build_object('applied', true, 'revision', v_revision, 'status', v_status);
end;
$$;
