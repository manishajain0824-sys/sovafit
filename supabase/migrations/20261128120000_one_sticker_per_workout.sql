-- One sticker per workout (product owner, 2026-11-28; packages/shared planAward). Once switched on, a workout finished
-- at or after the cutoff gives at most one sticker: its ladder animal, or a bonus sticker (a Legend, a streak landmark,
-- a rare find or a random drop, earned now or waiting in award_bonus_queue) in its place. Milestones are not stickers
-- and come with the animal. Random drops are half as likely (1 in 200) for those workouts. Workouts finished before
-- the cutoff keep everything they got, and a late award or a correction of one still follows the old rule (animal plus
-- at most one bonus), so nobody loses a sticker.
--
-- The rule SHIPS OFF: nothing changes for anyone until it is switched on by hand (see 1 and 2).
--
-- 1. app_config.one_sticker_from (new): when the rule starts. Null here (off). To switch it on, once the gate in 2 is
--    met, always with now() (never a past time: workouts already finished keep the rule they were awarded under, and a
--    past cutoff would only change workouts still waiting for the catch-up job):
--      update public.app_config set one_sticker_from = now();
--    Back to null turns it off for workouts finished from then on (a kill switch).
-- 2. app_config.one_sticker_min_build (new): the first iOS build whose reveal handles an award with no animal (16,
--    archived from 6c8b4f9e with the reveal fix; build 15 shows its offline animal preview instead). The rule only applies while ios_min_build is at least
--    this, i.e. once every older phone sees the "update the app" screen; null keeps it off whatever the cutoff.
-- 3. one_sticker_cutoff() (new): the cutoff in force, both of the above (null: off). award_inputs (from 20261124100000)
--    sends it as one_sticker_from; award-workout passes it to planAward. Otherwise award_inputs is unchanged. An
--    award-workout deployed before this change ignores it (the old rule); one deployed after it treats missing as null.
-- 4. Each award under the rule records result.oneSticker = true (planAward). A correction or re-finish follows that
--    record, never the cutoff as it is now, so moving or clearing the cutoff can never add a skipped animal.
--    apply_award (from 20261110008000): a correction or re-finish of a workout recorded under the rule whose bonus
--    sticker took the place of its animal never adds an animal later (two stickers). Otherwise unchanged.
--
-- 5. build_community_card (from 20261107006000): a shared workout card of an award marked oneSticker with no animal
--    shows its bonus sticker (stickerKey; no multiple, so the card says what was lifted without an animal). The apps
--    already draw any sticker key there. Otherwise unchanged.
--
-- Nothing stored changes shape: awards.result.ladder could already be null (a workout under the lightest animal), and
-- oneSticker is a new optional key the phones ignore.

alter table public.app_config
  add column one_sticker_from timestamptz,
  add column one_sticker_min_build int check (one_sticker_min_build > 0);

comment on column public.app_config.one_sticker_from is
  'Workouts finished at or after this give one sticker (the animal or a bonus sticker instead); null = old rule. '
  'Set with now() only. Applies once ios_min_build >= one_sticker_min_build.';
comment on column public.app_config.one_sticker_min_build is
  'First iOS build whose reveal handles an award with no animal. The one-sticker rule applies once ios_min_build >= this; null = off.';

update public.app_config set one_sticker_min_build = 16;

create function public.one_sticker_cutoff() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select (select case when c.one_sticker_min_build is not null and c.ios_min_build >= c.one_sticker_min_build
      then c.one_sticker_from end
    from public.app_config c limit 1);
$$;

revoke execute on function public.one_sticker_cutoff() from public, anon, authenticated;
grant execute on function public.one_sticker_cutoff() to service_role;

-- Whether a workout finished at this time would be awarded under the rule now (for support queries and tests).
create function public.one_sticker_applies(p_finished_at timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_finished_at >= public.one_sticker_cutoff(), false);
$$;

revoke execute on function public.one_sticker_applies(timestamptz) from public, anon, authenticated;
grant execute on function public.one_sticker_applies(timestamptz) to service_role;

-- Whether a stored award gave a bonus sticker (the shared awardBonusStickers): a drop, a rare find, a landmark, a Legend.
create function public.award_has_bonus_sticker(p_result jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_result ->> 'drop', '') <> ''
    or jsonb_array_length(case jsonb_typeof(p_result -> 'rare') when 'array' then p_result -> 'rare' else '[]' end) > 0
    or jsonb_array_length(case jsonb_typeof(p_result -> 'landmarks') when 'array' then p_result -> 'landmarks' else '[]' end) > 0
    or jsonb_array_length(case jsonb_typeof(p_result -> 'legends') when 'array' then p_result -> 'legends' else '[]' end) > 0;
$$;

revoke execute on function public.award_has_bonus_sticker(jsonb) from public, anon, authenticated;
grant execute on function public.award_has_bonus_sticker(jsonb) to service_role;

create or replace function public.award_inputs(p_log_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'log', jsonb_build_object('id', t.id, 'client_id', t.client_id, 'workspace_id', t.workspace_id,
      'status', t.status, 'revision', t.revision,
      'is_client', exists (select 1 from public.workspace_members m
        where m.workspace_id = t.workspace_id and m.user_id = t.client_id and m.role = 'client')),
    'time_zone', (select p.time_zone from public.profiles p where p.id = t.client_id),
    'award', (select a.result from public.awards a where a.log_id = t.id),
    'award_revision', (select a.log_revision from public.awards a where a.log_id = t.id),
    'history_version', public.award_history_version(t.client_id, t.workspace_id),
    -- The bonuses waiting to be given, and their fingerprint (apply_award checks it before changing the queue).
    'bonus_queue', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'earned_log_id', q.earned_log_id,
        'kind', q.kind, 'key', q.sticker_key, 'value', q.value, 'earned_at', q.earned_at, 'seq', q.seq)
        order by q.seq)
      from public.award_bonus_queue q where q.client_id = t.client_id and q.workspace_id = t.workspace_id), '[]'::jsonb),
    'bonus_queue_version', public.award_bonus_queue_version(t.client_id, t.workspace_id),
    -- Whether the dinosaurs and Legends may be granted (see new_stickers_on above).
    'new_stickers', public.new_stickers_on(),
    -- When the one-sticker rule starts (null: off, the old rule). See the header.
    'one_sticker_from', public.one_sticker_cutoff(),
    'owned', coalesce((select jsonb_agg(jsonb_build_object('key', s.sticker_key, 'count', s.count, 'shiny', s.shiny))
      from public.sticker_awards s where s.client_id = t.client_id and s.workspace_id = t.workspace_id), '[]'::jsonb),
    'owned_total', (select coalesce(sum(s.count), 0) from public.sticker_awards s
      where s.client_id = t.client_id and s.workspace_id = t.workspace_id),
    'ladder_awards', coalesce((select jsonb_agg(jsonb_build_object('log_id', l.id, 'finished_at', l.finished_at,
        'key', a.result #>> '{ladder,key}') order by l.finished_at, l.id)
      from public.awards a join public.workout_logs l on l.id = a.log_id
      where a.client_id = t.client_id and a.workspace_id = t.workspace_id
        and l.finished_at is not null and a.result #>> '{ladder,key}' is not null), '[]'::jsonb),
    'logs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'workout_id', l.workout_id, 'name', l.name, 'status', l.status, 'started_at', l.started_at,
        'finished_at', l.finished_at, 'last_activity_at', l.last_activity_at, 'auto_finished', l.auto_finished,
        'revision', l.revision, 'notes', l.notes,
        'log_blocks', coalesce((
          select jsonb_agg(jsonb_build_object('id', b.id, 'position', b.position, 'kind', b.kind,
            'section_id', b.section_id, 'section_name', b.section_name, 'picked_exercise_id', b.picked_exercise_id,
            'log_exercises', coalesce((
              select jsonb_agg(jsonb_build_object('id', e.id, 'position', e.position, 'exercise_id', e.exercise_id,
                'planned_workout_exercise_id', e.planned_workout_exercise_id,
                'swapped_from_exercise_id', e.swapped_from_exercise_id, 'note', e.note,
                -- What this log measured when it differs from the library kind (null: the library kind).
                'tracking_type', e.tracking_type, 'each_side', e.each_side, 'tempo', e.tempo,
                'exercises', (select jsonb_build_object('name', x.name, 'tracking_type', x.tracking_type)
                  from public.exercises x where x.id = e.exercise_id),
                'log_sets', coalesce((
                  select jsonb_agg(jsonb_build_object('id', s.id, 'position', s.position, 'set_type', s.set_type,
                    'target_reps_min', s.target_reps_min, 'target_reps_max', s.target_reps_max,
                    'target_weight_kg', s.target_weight_kg, 'target_duration_s', s.target_duration_s,
                    'target_distance_m', s.target_distance_m, 'to_failure', s.to_failure,
                    'rest_seconds', s.rest_seconds, 'actual_reps', s.actual_reps,
                    'actual_weight_kg', s.actual_weight_kg, 'actual_duration_s', s.actual_duration_s,
                    'actual_distance_m', s.actual_distance_m, 'completed_at', s.completed_at) order by s.position)
                  from public.log_sets s where s.log_exercise_id = e.id and s.completed_at is not null
                ), '[]'::jsonb)) order by e.position)
              from public.log_exercises e where e.block_id = b.id
            ), '[]'::jsonb)) order by b.position)
          from public.log_blocks b where b.log_id = l.id
        ), '[]'::jsonb)) order by l.finished_at, l.id)
      from public.workout_logs l
      where l.client_id = t.client_id and l.workspace_id = t.workspace_id and l.status = 'completed'
    ), '[]'::jsonb))
  from public.workout_logs t where t.id = p_log_id;
$$;

revoke execute on function public.award_inputs(uuid) from public, anon, authenticated;
grant execute on function public.award_inputs(uuid) to service_role;

create or replace function public.apply_award(p_log_id uuid, p_result jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_log public.workout_logs%rowtype;
  v_mode text := p_result ->> 'mode';
  v_existing jsonb;
  v_existing_revision integer;
  v_result jsonb;
  v_status text;
  v_stats jsonb := p_result -> 'stats';
  v_old_key text;
  v_new_key text;
  v_multiple jsonb;
  v_row public.sticker_awards%rowtype;
  v_is_new boolean;
  v_bonus jsonb := p_result -> 'bonus';
begin
  if v_mode is null or v_mode not in ('award', 'recompute')
    or p_result ->> 'history_version' is null
    or jsonb_typeof(p_result -> 'award') is distinct from 'object'
    or jsonb_typeof(p_result -> 'stickers') is distinct from 'array'
    or jsonb_typeof(p_result -> 'records') is distinct from 'array'
    or jsonb_typeof(v_stats) is distinct from 'object' then
    raise exception 'apply_award needs a mode, a history version, an award, stickers, records and stats.'
      using errcode = '22023';
  end if;
  if v_bonus is not null and (jsonb_typeof(v_bonus) is distinct from 'object'
    or v_bonus ->> 'queue_version' is null
    or jsonb_typeof(coalesce(v_bonus -> 'discard', '[]')) is distinct from 'array'
    or jsonb_typeof(coalesce(v_bonus -> 'enqueue', '[]')) is distinct from 'array'
    or (v_bonus -> 'from_queue' is not null and jsonb_typeof(v_bonus -> 'from_queue') not in ('string', 'null'))) then
    raise exception 'apply_award''s bonus needs a queue version, and lists of rows to discard and bonuses to queue.'
      using errcode = '22023';
  end if;

  -- One award per log, even when the phone and the catch-up job call at the same moment: the second waits here,
  -- then finds the first one's row.
  perform pg_advisory_xact_lock(hashtextextended('award:' || p_log_id::text, 0));

  select * into v_log from public.workout_logs l where l.id = p_log_id;
  if not found then
    raise exception 'Workout log % not found.', p_log_id using errcode = 'P0002';
  end if;
  if v_log.status <> 'completed' then
    raise exception 'Only finished workouts earn awards.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.workspace_members m
      where m.workspace_id = v_log.workspace_id and m.user_id = v_log.client_id and m.role = 'client') then
    raise exception 'You are no longer a client of this coach.' using errcode = '42501', hint = 'not_a_client';
  end if;

  -- Awards for different logs of one client write the same sticker, best and stats rows: one at a time.
  perform pg_advisory_xact_lock(hashtextextended('award-client:' || v_log.client_id::text, 0));

  select a.result, a.log_revision into v_existing, v_existing_revision
  from public.awards a where a.log_id = p_log_id;

  if v_existing is not null and v_mode = 'award' and v_existing_revision = v_log.revision then
    return jsonb_build_object('status', 'existing', 'result', v_existing);
  end if;

  -- The bests and stats below are rebuilt from the logs: refuse if they changed since they were read.
  if public.award_history_version(v_log.client_id, v_log.workspace_id) is distinct from p_result ->> 'history_version' then
    return jsonb_build_object('status', 'conflict');
  end if;

  if v_existing is null then
    if (select coalesce(sum(s.count), 0) from public.sticker_awards s
        where s.client_id = v_log.client_id and s.workspace_id = v_log.workspace_id)
        is distinct from (p_result ->> 'owned_total')::bigint then
      return jsonb_build_object('status', 'conflict');
    end if;

    if v_bonus is not null then
      -- The queue changes were worked out from the queue as read: refuse if it changed since.
      if public.award_bonus_queue_version(v_log.client_id, v_log.workspace_id)
          is distinct from v_bonus ->> 'queue_version' then
        return jsonb_build_object('status', 'conflict');
      end if;
      -- The bonus this workout hands out from the queue, and rows no longer due.
      delete from public.award_bonus_queue q
      where q.client_id = v_log.client_id and q.workspace_id = v_log.workspace_id
        and (q.id::text = v_bonus ->> 'from_queue'
          or q.id::text in (select jsonb_array_elements_text(coalesce(v_bonus -> 'discard', '[]'))));
      -- What this workout earned but does not give waits, in the order sent (highest priority first).
      insert into public.award_bonus_queue (client_id, workspace_id, earned_log_id, kind, sticker_key, value, earned_at)
      select v_log.client_id, v_log.workspace_id, v_log.id, e.kind, e.key, e.value, v_log.finished_at
      from rows from (jsonb_to_recordset(coalesce(v_bonus -> 'enqueue', '[]'))
        as (kind text, key text, value integer)) with ordinality as e(kind, key, value, ord)
      order by e.ord;
    end if;

    insert into public.sticker_awards as cur (client_id, workspace_id, sticker_key, shiny, first_log_id)
    select v_log.client_id, v_log.workspace_id, s.key, coalesce(s.shiny, false), v_log.id
    from jsonb_to_recordset(p_result -> 'stickers') as s(key text, shiny boolean)
    on conflict (client_id, workspace_id, sticker_key) do update
      set count = cur.count + 1,
          shiny = cur.shiny or excluded.shiny,
          last_earned_at = now();

    v_result := p_result -> 'award';
    insert into public.awards (log_id, client_id, workspace_id, result, log_revision)
    values (v_log.id, v_log.client_id, v_log.workspace_id, v_result, v_log.revision);
    v_status := 'awarded';
  else
    -- A correction or a re-finish never rolls again and never adds a second animal: a workout keeps its animal
    -- forever (only its multiple follows the corrected volume, and may fall under 1). The PRs this log set are
    -- replaced. Only a workout that had no animal and now reaches one gets one, once.
    -- Under the one-sticker rule (recorded on the award), only if it got no bonus sticker either (20261128120000).
    v_result := jsonb_set(v_existing, '{prs}', coalesce(p_result -> 'award' -> 'prs', '[]'::jsonb));
    v_old_key := v_existing #>> '{ladder,key}';
    v_new_key := p_result #>> '{award,ladder,key}';
    v_multiple := p_result #> '{award,ladder,multiple}';

    if v_old_key is not null then
      -- award-workout always sends the stored animal back; anything else is ignored.
      if v_new_key = v_old_key and jsonb_typeof(v_multiple) = 'number' then
        v_result := jsonb_set(v_result, '{ladder,multiple}', v_multiple);
      end if;
    elsif v_new_key is not null
      -- One sticker per workout: a workout whose bonus sticker took the place of its animal never gets one later.
      -- (the rule the award was first given under, never the cutoff now).
      and not (coalesce(v_existing -> 'oneSticker' = 'true'::jsonb, false) and public.award_has_bonus_sticker(v_existing)) then
      -- Counts and shiny come from the rows, read under the client lock above, so no stale count can be written.
      select * into v_row from public.sticker_awards s
      where s.client_id = v_log.client_id and s.workspace_id = v_log.workspace_id and s.sticker_key = v_new_key
      for update;
      v_is_new := not found;
      if v_is_new then
        -- No roll on a correction, so a new animal is never shiny.
        insert into public.sticker_awards (client_id, workspace_id, sticker_key, shiny, first_log_id)
        values (v_log.client_id, v_log.workspace_id, v_new_key, false, v_log.id)
        returning * into v_row;
      else
        update public.sticker_awards s set count = s.count + 1, last_earned_at = now()
        where s.client_id = v_log.client_id and s.workspace_id = v_log.workspace_id and s.sticker_key = v_new_key
        returning * into v_row;
      end if;
      v_result := jsonb_set(v_result, '{ladder}', jsonb_build_object('key', v_new_key,
        'multiple', coalesce(v_multiple, 'null'::jsonb), 'isNew', v_is_new, 'count', v_row.count,
        'shiny', v_row.shiny));
    end if;

    -- The stored volume follows the correction too (award-workout works it out with the shared logVolumeKg).
    if jsonb_typeof(p_result #> '{award,volumeKg}') = 'number' then
      v_result := jsonb_set(v_result, '{volumeKg}', p_result #> '{award,volumeKg}');
    end if;

    update public.awards a set result = v_result, log_revision = v_log.revision where a.log_id = p_log_id;
    v_status := 'recomputed';
  end if;

  -- The bests: drop the ones no longer held, then upsert the rest through the two partial unique indexes.
  delete from public.personal_records p
  where p.client_id = v_log.client_id and p.workspace_id = v_log.workspace_id
    and not exists (
      select 1 from jsonb_to_recordset(p_result -> 'records') as r(exercise_id uuid, kind text, value_kg numeric)
      where r.exercise_id = p.exercise_id and r.kind = p.kind
        and (p.kind <> 'reps_at_weight' or r.value_kg::numeric(8,3) = p.value_kg));

  insert into public.personal_records as cur
    (client_id, workspace_id, exercise_id, kind, value_kg, reps, log_id, achieved_at)
  select v_log.client_id, v_log.workspace_id, r.exercise_id, r.kind, r.value_kg, r.reps, r.log_id, r.achieved_at
  from jsonb_to_recordset(p_result -> 'records')
    as r(exercise_id uuid, kind text, value_kg numeric, reps integer, log_id uuid, achieved_at timestamptz)
  where r.kind <> 'reps_at_weight'
  on conflict (client_id, workspace_id, exercise_id, kind) where kind <> 'reps_at_weight' do update
    set value_kg = excluded.value_kg, reps = excluded.reps, log_id = excluded.log_id,
        achieved_at = excluded.achieved_at
    where (cur.value_kg, cur.reps, cur.log_id, cur.achieved_at)
      is distinct from (excluded.value_kg, excluded.reps, excluded.log_id, excluded.achieved_at);

  insert into public.personal_records as cur
    (client_id, workspace_id, exercise_id, kind, value_kg, reps, log_id, achieved_at)
  select v_log.client_id, v_log.workspace_id, r.exercise_id, r.kind, r.value_kg, r.reps, r.log_id, r.achieved_at
  from jsonb_to_recordset(p_result -> 'records')
    as r(exercise_id uuid, kind text, value_kg numeric, reps integer, log_id uuid, achieved_at timestamptz)
  where r.kind = 'reps_at_weight'
  on conflict (client_id, workspace_id, exercise_id, value_kg) where kind = 'reps_at_weight' do update
    set reps = excluded.reps, log_id = excluded.log_id, achieved_at = excluded.achieved_at
    where (cur.reps, cur.log_id, cur.achieved_at)
      is distinct from (excluded.reps, excluded.log_id, excluded.achieved_at);

  insert into public.client_stats as cur (client_id, workspace_id, workouts, streak, streak_week, best_streak,
    journey_week, pr_count, lifetime_volume_kg, updated_at)
  values (v_log.client_id, v_log.workspace_id, (v_stats ->> 'workouts')::integer, (v_stats ->> 'streak')::integer,
    (v_stats ->> 'streak_week')::date, (v_stats ->> 'best_streak')::integer, (v_stats ->> 'journey_week')::integer,
    (v_stats ->> 'pr_count')::integer, (v_stats ->> 'lifetime_volume_kg')::numeric, now())
  on conflict (client_id, workspace_id) do update
    set workouts = excluded.workouts, streak = excluded.streak, streak_week = excluded.streak_week,
        best_streak = excluded.best_streak, journey_week = excluded.journey_week, pr_count = excluded.pr_count,
        lifetime_volume_kg = excluded.lifetime_volume_kg, updated_at = now();

  return jsonb_build_object('status', v_status, 'result', v_result);
end;
$$;

revoke execute on function public.apply_award(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.apply_award(uuid, jsonb) to service_role;

-- The bonus sticker a stored award gave, in the order the apps show them (a Legend, a drop, a rare find, a landmark).
create function public.award_bonus_sticker_key(p_result jsonb) returns text
language sql immutable set search_path = '' as $$
  select coalesce(
    case when jsonb_typeof(p_result -> 'legends') = 'array' then p_result #>> '{legends,0}' end,
    nullif(p_result ->> 'drop', ''),
    case when jsonb_typeof(p_result -> 'rare') = 'array' then p_result #>> '{rare,0}' end,
    case when jsonb_typeof(p_result -> 'landmarks') = 'array' then p_result #>> '{landmarks,0}' end);
$$;

revoke execute on function public.award_bonus_sticker_key(jsonb) from public, anon, authenticated;
grant execute on function public.award_bonus_sticker_key(jsonb) to service_role;

create or replace function public.build_community_card(p_workspace_id uuid, p_author_id uuid, p_card jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_kind text;
  v_log public.workout_logs%rowtype;
  v_award jsonb;
  v_sticker public.sticker_awards%rowtype;
  v_prs jsonb;
begin
  if jsonb_typeof(p_card) is distinct from 'object' then
    raise exception 'Card must be an object' using errcode = '22023';
  end if;
  v_kind := p_card ->> 'kind';
  if v_kind = 'sticker' then
    if exists (select 1 from jsonb_object_keys(p_card) k where k not in ('kind', 'stickerKey'))
      or jsonb_typeof(p_card -> 'stickerKey') is distinct from 'string' then
      raise exception 'A sticker card names only the sticker' using errcode = '22023';
    end if;
    select * into v_sticker from public.sticker_awards a
    where a.client_id = p_author_id and a.workspace_id = p_workspace_id and a.sticker_key = p_card ->> 'stickerKey';
    if not found then
      raise exception 'You can only share stickers you have' using errcode = '42501';
    end if;
    return jsonb_build_object('kind', 'sticker', 'stickerKey', v_sticker.sticker_key, 'shiny', v_sticker.shiny,
      'count', v_sticker.count);
  end if;

  if v_kind not in ('workout', 'pr') or v_kind is null then
    raise exception 'Unknown card' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(p_card) k where k not in ('kind', 'logId'))
    or coalesce(p_card ->> 'logId', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'A workout card names only the workout' using errcode = '22023';
  end if;
  select * into v_log from public.workout_logs l
  where l.id = (p_card ->> 'logId')::uuid and l.client_id = p_author_id and l.workspace_id = p_workspace_id
    and l.status = 'completed';
  if not found then
    raise exception 'You can only share your own finished workouts' using errcode = '42501';
  end if;
  select a.result into v_award from public.awards a where a.log_id = v_log.id and a.client_id = p_author_id;

  if v_kind = 'workout' then
    return jsonb_build_object(
      'kind', 'workout',
      'logId', v_log.id,
      'workoutName', left(v_log.name, 120),
      'finishedAt', v_log.finished_at,
      'exerciseCount', (select count(*) from public.log_exercises e join public.log_blocks b on b.id = e.block_id
        where b.log_id = v_log.id),
      'setCount', (select count(*) from public.log_sets st join public.log_exercises e on e.id = st.log_exercise_id
        join public.log_blocks b on b.id = e.block_id where b.log_id = v_log.id and st.completed_at is not null),
      -- The animal; for a workout under the one-sticker rule whose bonus sticker took its place, that sticker
      -- (no multiple, so the card says what was lifted without an animal comparison).
      'stickerKey', coalesce(v_award #>> '{ladder,key}',
        case when coalesce(v_award -> 'oneSticker' = 'true'::jsonb, false) then public.award_bonus_sticker_key(v_award) end),
      'multiple', v_award #> '{ladder,multiple}',
      'shiny', coalesce((v_award #>> '{ladder,shiny}')::boolean, false),
      -- Copied from the stored award (award-workout worked it out); null for an award stored before volumes were.
      'volumeKg', case when jsonb_typeof(v_award -> 'volumeKg') = 'number' then
        case when (v_award ->> 'volumeKg')::numeric >= 0 then v_award -> 'volumeKg' end end);
  end if;

  select jsonb_agg(jsonb_build_object(
      'exerciseName', coalesce(left(x.name, 120), 'Exercise'),
      'prKind', pr ->> 'kind',
      'valueKg', pr -> 'valueKg',
      'reps', pr -> 'reps') order by ord)
    into v_prs
  from jsonb_array_elements(coalesce(v_award -> 'prs', '[]'::jsonb)) with ordinality as t(pr, ord)
  left join public.exercises x on x.id = case
    when pr ->> 'exerciseId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (pr ->> 'exerciseId')::uuid
  end
  where ord <= 5;
  if v_prs is null then
    raise exception 'This workout set no personal bests' using errcode = '22023';
  end if;
  return jsonb_build_object('kind', 'pr', 'logId', v_log.id, 'workoutName', left(v_log.name, 120),
    'finishedAt', v_log.finished_at, 'prs', v_prs);
end;
$$;

revoke execute on function public.build_community_card(uuid, uuid, jsonb) from public, anon, authenticated;
