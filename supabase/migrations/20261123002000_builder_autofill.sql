-- Builder auto-fill and Client picks (PO-approved boards WB1 and WB2, 2026-11-23).
--
-- workout_sets.auto_filled: the coach builder's mark for a later working set that still copies the exercise's first
--   working set (shown dashed) until the coach edits it, so the link survives reopening the workout. Editor-only: the
--   client app never reads it, and it is not part of workout_content_hash (Live Sync), so a workout hashes as before.
-- workout_exercises.client_picks: the coach left every set blank on purpose ("Client picks (shows their last time)").
--   Kept only while no set has a value. Not hashed either (the client app shows it from next week's build).
--
-- Existing rows default to false. The functions below are the latest versions (save_workout and copy_workout_children
-- from 20261121007000) with only the new columns added; security is unchanged (save_workout stays security invoker
-- and writes through the column grants below; copy_workout_children stays security definer with execute revoked).
-- save_workout always writes both from the doc (a doc without them, an old open tab, saves false: the coach is just
-- asked again / the sets stop following set 1, nothing is lost).

-- 1. Columns ------------------------------------------------------------------------------------------------------

alter table public.workout_sets add column auto_filled boolean not null default false;
alter table public.workout_exercises add column client_picks boolean not null default false;

grant insert (auto_filled), update (auto_filled) on public.workout_sets to authenticated;
grant insert (client_picks), update (client_picks) on public.workout_exercises to authenticated;

-- 2. save_workout: writes both. ------------------------------------------------------------------------------------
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

        insert into public.workout_sets (id, workout_exercise_id, position, set_type, target_reps_min, target_reps_max,
          target_weight_kg, target_duration_s, target_distance_m, to_failure, rest_seconds, note, auto_filled)
        values (v_set_id, v_ex_id, v_set_pos, v_set_type,
          (v_set ->> 'targetRepsMin')::smallint, (v_set ->> 'targetRepsMax')::smallint,
          (v_set ->> 'targetWeightKg')::numeric, (v_set ->> 'targetDurationS')::integer,
          (v_set ->> 'targetDistanceM')::numeric, coalesce((v_set ->> 'toFailure')::boolean, false),
          -- Drops have no rest timer (the shared schema applies the same rule).
          case when v_set_type = 'drop' then 0 else coalesce((v_set ->> 'restSeconds')::smallint, 0) end,
          v_set ->> 'note',
          -- Only a later working set follows set 1 (warm-ups and drops never do).
          v_set_type = 'normal' and v_set_pos > 0 and coalesce(
            case when jsonb_typeof(v_set -> 'autoFilled') = 'boolean' then (v_set ->> 'autoFilled')::boolean end, false))
        on conflict (id) do update set position = excluded.position, set_type = excluded.set_type,
            target_reps_min = excluded.target_reps_min, target_reps_max = excluded.target_reps_max,
            target_weight_kg = excluded.target_weight_kg, target_duration_s = excluded.target_duration_s,
            target_distance_m = excluded.target_distance_m, to_failure = excluded.to_failure,
            rest_seconds = excluded.rest_seconds, note = excluded.note, auto_filled = excluded.auto_filled
          where public.workout_sets.workout_exercise_id = excluded.workout_exercise_id
            and (public.workout_sets.position, public.workout_sets.set_type, public.workout_sets.target_reps_min,
                 public.workout_sets.target_reps_max, public.workout_sets.target_weight_kg,
                 public.workout_sets.target_duration_s, public.workout_sets.target_distance_m,
                 public.workout_sets.to_failure, public.workout_sets.rest_seconds, public.workout_sets.note,
                 public.workout_sets.auto_filled)
              is distinct from (excluded.position, excluded.set_type, excluded.target_reps_min,
                 excluded.target_reps_max, excluded.target_weight_kg, excluded.target_duration_s,
                 excluded.target_distance_m, excluded.to_failure, excluded.rest_seconds, excluded.note,
                 excluded.auto_filled);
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

-- 3. copy_workout_children: copies both, so assignment, Live Sync, invite plans and copies keep them. --------------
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
    target_weight_kg, target_duration_s, target_distance_m, to_failure, rest_seconds, note, auto_filled)
  select gen_random_uuid(), em.new_id, s.position, s.set_type, s.target_reps_min, s.target_reps_max,
    s.target_weight_kg, s.target_duration_s, s.target_distance_m, s.to_failure, s.rest_seconds, s.note, s.auto_filled
  from unnest(v_old_exercises, v_new_exercises) as em(old_id, new_id)
  join public.workout_sets s on s.workout_exercise_id = em.old_id;
end;
$$;

revoke execute on function public.copy_workout_children(uuid, uuid) from public, anon, authenticated;
