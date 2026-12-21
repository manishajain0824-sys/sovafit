-- A shared workout card looks like the Workout Summary the author saw (MJ, 19 Dec: the post should look exactly like the
-- summary). award-workout now stores the summary in the award (award.summary: headline counts and the total this time
-- against last time; award.summaryExercises: each exercise's best set this time and last time, in kg). This copies
-- them onto the workout card, keys whitelisted (private.share_tally for each exercise), as two fields:
--   summary           the headline and the total
--   summaryExercises  the exercises (names and weights); a separate field so the apps can stop drawing it, or a later
--                     migration drop it, without touching the first
-- Cards of awards stored before this have neither; the apps draw those as they always did. Everything else is
-- build_community_card as of 20261205950000 (still private: revoked from public, anon and authenticated).

create or replace function private.share_tally(p_t jsonb) returns jsonb
language sql immutable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'exerciseId', p_t -> 'exerciseId', 'name', left(p_t ->> 'name', 120), 'style', p_t -> 'style', 'perSide', p_t -> 'perSide',
    'best', case when jsonb_typeof(p_t -> 'best') = 'object'
      then jsonb_build_object('weightKg', p_t #> '{best,weightKg}', 'reps', p_t #> '{best,reps}') end,
    'heaviestKg', p_t -> 'heaviestKg', 'bestReps', p_t -> 'bestReps', 'bestSeconds', p_t -> 'bestSeconds', 'meters', p_t -> 'meters')
$$;
revoke execute on function private.share_tally(jsonb) from public, anon, authenticated;

create or replace function public.build_community_card(p_workspace_id uuid, p_author_id uuid, p_card jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_kind text;
  v_log public.workout_logs%rowtype;
  v_award jsonb;
  v_sticker public.sticker_awards%rowtype;
  v_prs jsonb;
  v_earn_id uuid;
  v_earn_award jsonb;
  v_from text;
  v_key text;
  v_first boolean;
  v_out jsonb;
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
    -- The newest finished workout that earned it: only the author's own, in this workspace.
    select a.log_id, a.result into v_earn_id, v_earn_award
    from public.awards a
    join public.workout_logs l on l.id = a.log_id
    where a.client_id = p_author_id and a.workspace_id = p_workspace_id
      and l.client_id = p_author_id and l.workspace_id = p_workspace_id and l.status = 'completed'
      and (a.result #>> '{ladder,key}' = v_sticker.sticker_key
        or a.result ->> 'drop' = v_sticker.sticker_key
        or (jsonb_typeof(a.result -> 'rare') = 'array' and a.result -> 'rare' ? v_sticker.sticker_key)
        or (jsonb_typeof(a.result -> 'landmarks') = 'array' and a.result -> 'landmarks' ? v_sticker.sticker_key)
        or (jsonb_typeof(a.result -> 'legends') = 'array' and a.result -> 'legends' ? v_sticker.sticker_key)
        or (jsonb_typeof(a.result -> 'specials') = 'array' and a.result -> 'specials' ? v_sticker.sticker_key))
    order by l.finished_at desc nulls last, a.created_at desc
    limit 1;
    if found then
      v_from := 'latest';
    elsif v_sticker.first_log_id is not null then
      -- No award names it: the workout that first earned it, if it is still the author's and finished.
      select l.id into v_earn_id from public.workout_logs l
      where l.id = v_sticker.first_log_id and l.client_id = p_author_id and l.workspace_id = p_workspace_id
        and l.status = 'completed';
      if found then
        v_from := 'first';
        select a.result into v_earn_award from public.awards a
        where a.log_id = v_earn_id and a.client_id = p_author_id and a.workspace_id = p_workspace_id;
      end if;
    end if;
    return jsonb_build_object('kind', 'sticker', 'stickerKey', v_sticker.sticker_key, 'shiny', v_sticker.shiny,
      'count', v_sticker.count,
      'numbersFrom', v_from,
      -- Copied from that workout's stored award; null without one, or for one stored before volumes were.
      'volumeKg', case when jsonb_typeof(v_earn_award -> 'volumeKg') = 'number' then
        case when (v_earn_award ->> 'volumeKg')::numeric >= 0 then v_earn_award -> 'volumeKg' end end,
      'setCount', case when v_earn_id is not null then
        (select count(*) from public.log_sets st join public.log_exercises e on e.id = st.log_exercise_id
          join public.log_blocks b on b.id = e.block_id where b.log_id = v_earn_id and st.completed_at is not null)
      end);
  end if;

  if v_kind not in ('workout', 'pr') or v_kind is null then
    raise exception 'Unknown card' using errcode = '22023';
  end if;
  -- `exercises: true` (the share preview's switch, off by default) asks for each exercise's best set on the card.
  -- The Share sheet's tick list: `sticker: false` leaves the animal off (sticker is on when missing, as before); the
  -- summary goes on the card only when the request says `summary: true` (missing means off, so an older app that sends
  -- just {kind, logId} never shares the summary without asking). Workout cards only: a pr card names only its log.
  if exists (select 1 from jsonb_object_keys(p_card) k where k not in ('kind', 'logId', 'exercises', 'sticker', 'summary'))
    or (v_kind = 'pr' and p_card ?| array['exercises', 'sticker', 'summary'])
    or (p_card ? 'exercises' and jsonb_typeof(p_card -> 'exercises') is distinct from 'boolean')
    or (p_card ? 'sticker' and jsonb_typeof(p_card -> 'sticker') is distinct from 'boolean')
    or (p_card ? 'summary' and jsonb_typeof(p_card -> 'summary') is distinct from 'boolean')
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
    v_key := coalesce(v_award #>> '{ladder,key}',
      case when coalesce(v_award -> 'oneSticker' = 'true'::jsonb, false) then public.award_bonus_sticker_key(v_award) end);
    if v_key is not null then
      select * into v_sticker from public.sticker_awards a
      where a.client_id = p_author_id and a.workspace_id = p_workspace_id and a.sticker_key = v_key;
      v_first := case
        when found and v_sticker.first_log_id = v_log.id then true
        when v_award #>> '{ladder,key}' = v_key and jsonb_typeof(v_award #> '{ladder,isNew}') = 'boolean'
          then (v_award #>> '{ladder,isNew}')::boolean
        when found then false
      end;
    end if;
    v_out := jsonb_build_object(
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
        case when (v_award ->> 'volumeKg')::numeric >= 0 then v_award -> 'volumeKg' end end)
      || case when v_key is not null then jsonb_build_object('firstEarn', v_first) else '{}'::jsonb end
      -- The Workout Summary the author saw (award-workout stored it in the award): the headline and the total, and, as a
      -- field of its own, each exercise's best set this time and last time, only when the request says `exercises: true`. Only whitelisted keys are copied.
      || case when p_card -> 'summary' = 'true'::jsonb and jsonb_typeof(v_award -> 'summary') = 'object' then jsonb_build_object('summary', jsonb_build_object(
          'hasPrevious', v_award #> '{summary,hasPrevious}', 'metric', v_award #> '{summary,metric}',
          'current', v_award #> '{summary,current}', 'previous', v_award #> '{summary,previous}',
          'up', v_award #> '{summary,up}', 'same', v_award #> '{summary,same}', 'total', v_award #> '{summary,total}'))
        else '{}'::jsonb end
      || case when p_card -> 'exercises' = 'true'::jsonb and p_card -> 'summary' = 'true'::jsonb
        and jsonb_typeof(v_award -> 'summaryExercises') = 'array' and jsonb_array_length(v_award -> 'summaryExercises') <= 40
        then jsonb_build_object('summaryExercises', (select coalesce(jsonb_agg(jsonb_build_object(
          'now', private.share_tally(e -> 'now'),
          'before', case when jsonb_typeof(e -> 'before') = 'object' then private.share_tally(e -> 'before') end)), '[]'::jsonb)
          from jsonb_array_elements(v_award -> 'summaryExercises') e))
        else '{}'::jsonb end;
    -- Without the sticker, no animal on the card (a card with a summary and no sticker draws as the summary alone).
    if p_card -> 'sticker' = 'false'::jsonb then
      -- The card shape stays valid for every reader (old apps, the coach web feed): the animal fields are null, not missing.
      v_out := (v_out - 'firstEarn') || jsonb_build_object('stickerKey', null, 'multiple', null, 'shiny', false);
      if not v_out ? 'summary' then
        raise exception 'Nothing to share without the sticker' using errcode = '22023';
      end if;
    elsif p_card -> 'summary' = 'false'::jsonb and v_key is null then
      raise exception 'Nothing to share without the summary' using errcode = '22023';
    end if;
    -- A stored card is capped at 4000 bytes (community_posts.card): drop the last exercises until it fits, so a long
    -- workout still posts (the headline and total always stay).
    while octet_length(v_out::text) > 3800 and jsonb_array_length(coalesce(v_out -> 'summaryExercises', '[]'::jsonb)) > 0 loop
      v_out := jsonb_set(v_out, '{summaryExercises}', (v_out -> 'summaryExercises') - (jsonb_array_length(v_out -> 'summaryExercises') - 1));
    end loop;
    return v_out;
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

-- apply_award (from 20261128120000): a recompute also copies the new summary and its exercises.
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

    -- The Workout Summary follows the correction too (20261220100000), so a re-finished workout never shares a stale one.
    if jsonb_typeof(p_result #> '{award,summary}') = 'object' then
      v_result := jsonb_set(v_result, '{summary}', p_result #> '{award,summary}');
    end if;
    if jsonb_typeof(p_result #> '{award,summaryExercises}') = 'array' then
      v_result := jsonb_set(v_result, '{summaryExercises}', p_result #> '{award,summaryExercises}');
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
