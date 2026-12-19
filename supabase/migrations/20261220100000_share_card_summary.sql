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
        case when (v_award ->> 'volumeKg')::numeric >= 0 then v_award -> 'volumeKg' end end)
      || case when v_key is not null then jsonb_build_object('firstEarn', v_first) else '{}'::jsonb end
      -- The Workout Summary the author saw (award-workout stored it in the award): the headline and the total, and, as a
      -- field of its own, each exercise's best set this time and last time. Only whitelisted keys are copied.
      || case when jsonb_typeof(v_award -> 'summary') = 'object' then jsonb_build_object('summary', jsonb_build_object(
          'hasPrevious', v_award #> '{summary,hasPrevious}', 'metric', v_award #> '{summary,metric}',
          'current', v_award #> '{summary,current}', 'previous', v_award #> '{summary,previous}',
          'up', v_award #> '{summary,up}', 'same', v_award #> '{summary,same}', 'total', v_award #> '{summary,total}'))
        else '{}'::jsonb end
      || case when jsonb_typeof(v_award -> 'summaryExercises') = 'array' and jsonb_array_length(v_award -> 'summaryExercises') <= 40
        then jsonb_build_object('summaryExercises', (select coalesce(jsonb_agg(jsonb_build_object(
          'now', private.share_tally(e -> 'now'),
          'before', case when jsonb_typeof(e -> 'before') = 'object' then private.share_tally(e -> 'before') end)), '[]'::jsonb)
          from jsonb_array_elements(v_award -> 'summaryExercises') e))
        else '{}'::jsonb end;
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
