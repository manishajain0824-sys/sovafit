-- AMRAP, database part 3 of 3 (plan: ~/sovafit-ops/plans/amrap.md, PR 3). Parts 1 and 2 (20261229400000_amrap_switch,
-- app_config.amrap_enabled; 20261229400100_amrap_level, profiles.workout_level) run first, each in its own transaction.
-- Additive: new nullable columns, checks, an index, grants and functions; nothing dropped, no existing row rewritten.
--
-- An AMRAP is an ordinary block (straight or superset, never a pick-one group) with a time (amrap_seconds) and an
-- optional name. A log keeps a snapshot of both plus the score (amrap_rounds) and the phone's clock (amrap_state).
-- The rules are PR 2's shared schemas (packages/shared/src/workouts/schema.ts AmrapPlan and the WorkoutDoc refine,
-- logs/schema.ts AmrapLog, AmrapState and amrapStateProblems); this file checks the same, never more on a log (a
-- refused log save rolls back the whole save, and the phone would then drop the workout). That includes plan reps per
-- round over 100, refused in a log (review 28 Dec, ruling a): the log refine checks the same (amrapLogRepsOver).
--
-- Old phones (plan section 2): a doc without the "amrap" key keeps what is stored (workout and log saves alike).
-- A client whose phone runs older code (a push device or a log they saved themselves, and no workout_level) can't be
-- given a NEW AMRAP block: a trigger on workout_blocks refuses it on every path that writes one for a client (assign,
-- program, Live Sync, any time, edit, day copy, invite, coach swap). The client's own actions (claim_invites, swapping
-- days) are never refused. The phone reports its level by writing profiles.workout_level (own row only).
-- The switch (app_config.amrap_enabled) stays off here; the screens read it.
--
-- Replaced functions, each from its newest body on main (checked 29 Dec against every migration below this one;
-- marked "AMRAP" or 20261229400200 where changed, everything else as in the source):
--   public.save_workout              20261208500000_exercise_metrics_choice.sql
--   public.copy_workout_children     20261202120100_cardio_logging.sql
--   public.workout_content_hash      20261202120100_cardio_logging.sql
--   public.award_inputs              20261224150000_award_inputs_swap_marks.sql
--   public.last_results              20261229140000_last_results_plan_weight.sql (keeps its target_weight_kg column)
--   public.coach_last_results        20261229140000_last_results_plan_weight.sql (keeps its target_weight_kg column)
--   public.progression_history       20261224190000_last_time_after_swap.sql
--   private.save_workout_log_as      20261229130000_client_added_workouts.sql (keeps rest day's link_added_workout)
-- A later migration that replaces one of these must start from the body here.
-- Gyms (feature/gym-definer-scope, 20261228090000_gym_function_scope.sql, not on this branch) replaces
-- public.progression_history too, swapping public.is_coach_of(w.workspace_id) for
-- private.can_coach_client(w.workspace_id, w.client_id): whichever ships second carries the other's change. Once
-- private.can_coach_client is live, public.clients_needing_update must use it in place of is_coach_of, and join the gym
-- inventory test that lists every definer function.

-- Limits: a migration that waits on a busy table must fail fast, not hold every save behind it (lock_timeout); and
-- once it holds the block tables, no single step (a check's scan of existing rows, the index build) may keep the app's
-- reads and saves of them waiting for long (statement_timeout). Either one rolls this file back whole; parts 1 and 2
-- stay applied (harmless on their own) and a later push retries this file only. The check fails the file if the
-- runner ever stops keeping a "set local" for the whole file (supabase db push runs each file as one transaction).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- Locks, taken once and up front. profiles and app_config are not locked here: parts 1 and 2 changed them, and this
-- file only reads profiles (in function bodies, a share lock that waits on no save).
-- workout_logs and workouts in EXCLUSIVE mode: no save can start (a save normally writes one of them first; a plan
-- save holds workouts before workout_logs, a log save the other way round), while plain reads go on. This file changes
-- neither.
-- Then workout_blocks and log_blocks in ACCESS EXCLUSIVE, which this file alters. A save already holding a block table
-- holds workout_logs or workouts too, so it finishes before this gets past the first lock.
-- Not deadlock-free: two saves take workout_logs and workouts in opposite orders (and an account delete takes profiles
-- before workouts), so one running save can hold the one this waits on next. Postgres then cancels one side: the
-- save (its phone keeps the workout and sends it again) or this file (rolled back whole; run the push again). No data
-- is lost either way. Run the deploy at a quiet hour to make it rare.
-- In a do block because "lock table" on its own is refused unless the migration runner opened an explicit transaction
-- (as 20261224070000_any_time_workouts.sql).
do $$ begin
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%); refusing to run without it', current_setting('lock_timeout');
  end if;
  lock table public.workout_logs, public.workouts in exclusive mode;
  lock table public.workout_blocks, public.log_blocks in access exclusive mode;
end $$;

-- 1. Columns and checks ------------------------------------------------------------------------------------------
alter table public.workout_blocks
  add column amrap_seconds integer,
  add column amrap_name text,
  add constraint workout_blocks_amrap_seconds_range check (amrap_seconds between 60 and 7200),
  add constraint workout_blocks_amrap_name_length check (char_length(amrap_name) between 1 and 100),
  add constraint workout_blocks_amrap_name_needs_time check (amrap_seconds is not null or amrap_name is null),
  add constraint workout_blocks_amrap_not_choice check (amrap_seconds is null or kind <> 'choice');

-- No kind check on log blocks: an older build's save must never be refused for a shape the plan allowed then.
alter table public.log_blocks
  add column amrap_seconds integer,
  add column amrap_name text,
  add column amrap_rounds smallint,
  add column amrap_state jsonb,
  add constraint log_blocks_amrap_seconds_range check (amrap_seconds between 60 and 7200),
  add constraint log_blocks_amrap_name_length check (char_length(amrap_name) between 1 and 100),
  add constraint log_blocks_amrap_rounds_range check (amrap_rounds between 0 and 500),
  -- "is null or": without it a row with no state fails (null and false is false), which is every ordinary block.
  add constraint log_blocks_amrap_state_shape check (
    amrap_state is null
    or (jsonb_typeof(amrap_state) = 'object'
      and octet_length(amrap_state::text) <= 40960
      and case when jsonb_typeof(amrap_state -> 'laps') = 'array' then jsonb_array_length(amrap_state -> 'laps') <= 500
          else false end)),
  add constraint log_blocks_amrap_needs_time check (
    amrap_seconds is not null or (amrap_name is null and amrap_rounds is null and amrap_state is null));

-- profiles.workout_level (the app level a phone reports) and app_config.amrap_enabled (the switch): parts 2 and 1.

-- A client's AMRAP scores (history, "best").
create index log_blocks_amrap_client_idx on public.log_blocks (client_id) where amrap_seconds is not null;

-- save_workout runs as the coach (security invoker): it writes the two plan columns; policies still apply.
grant insert (amrap_seconds, amrap_name), update (amrap_seconds, amrap_name) on public.workout_blocks to authenticated;

-- 2. Small checks shared by the save functions ----------------------------------------------------------------------
-- A JSON whole number between p_lo and p_hi (no upper bound when p_hi is null), as zod's .int().min().max().
create function private.amrap_whole(p jsonb, p_lo numeric, p_hi numeric) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'number' then
      (p #>> '{}')::numeric = trunc((p #>> '{}')::numeric)
      and (p #>> '{}')::numeric >= p_lo
      and (p_hi is null or (p #>> '{}')::numeric <= p_hi)
    else false end;
$$;

-- Whitespace off both ends, as zod's .trim().
create function private.amrap_trim(p text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(p, '^[[:space:]]+|[[:space:]]+$', '', 'g');
$$;

-- An AMRAP name: absent, null, or a string of 1 to 100 characters once trimmed.
create function private.amrap_name_ok(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p is null or jsonb_typeof(p) = 'null'
    or (jsonb_typeof(p) = 'string' and char_length(private.amrap_trim(p #>> '{}')) between 1 and 100);
$$;

-- Reps per round: an array of one whole number (1 to 100) per exercise (p_count of them, 1 to 8).
create function private.amrap_reps_ok(p jsonb, p_count integer) returns boolean
language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'array' then
      jsonb_array_length(p) between 1 and 8
      and jsonb_array_length(p) = p_count
      and not exists (select 1 from jsonb_array_elements(p) r where not private.amrap_whole(r.value, 1, 100))
    else false end;
$$;

revoke execute on function private.amrap_whole(jsonb, numeric, numeric), private.amrap_trim(text),
  private.amrap_name_ok(jsonb), private.amrap_reps_ok(jsonb, integer) from public, anon, authenticated, service_role;

-- 3. Who needs to update their app --------------------------------------------------------------------------------
-- True when the client has used an app (a push device, or a workout log they saved themselves) and their phone has
-- never reported a level that knows AMRAP. A client who never used an app is not refused: they install the current one.
create function private.client_needs_update(p_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.workout_level from public.profiles p where p.id = p_client), 0) < 1
    and (exists (select 1 from public.push_devices d where d.user_id = p_client)
      or exists (select 1 from public.workout_logs l where l.client_id = p_client and l.logged_by = p_client));
$$;
revoke execute on function private.client_needs_update(uuid) from public, anon, authenticated, service_role;

-- 4. No new AMRAP for an old phone ----------------------------------------------------------------------------------
-- Fires on a client's block when it becomes an AMRAP (a new AMRAP block, or a block turned into one). A block that
-- already was an AMRAP may change (its time, its name); a library or program block (no client) is never refused; nor
-- is the client's own action (claim_invites, swapping days).
create function private.amrap_client_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.amrap_seconds is null or new.client_id is null then
    return null;
  end if;
  if tg_op = 'UPDATE' and old.amrap_seconds is not null then
    return null;
  end if;
  if new.client_id = (select auth.uid()) then
    return null;
  end if;
  if private.client_needs_update(new.client_id) then
    raise exception 'This client needs to update their app before they can get an AMRAP.'
      using errcode = '55000', hint = 'client_needs_update', detail = new.client_id::text;
  end if;
  return null;
end;
$$;
revoke execute on function private.amrap_client_check() from public, anon, authenticated, service_role;

create trigger workout_blocks_amrap_client_check after insert or update of amrap_seconds on public.workout_blocks
  for each row execute function private.amrap_client_check();

-- The coach website asks before it offers an AMRAP: which of these clients (of the caller's workspace) must update.
create function public.clients_needing_update(p_workspace_id uuid, p_client_ids uuid[]) returns setof uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_coach_of(p_workspace_id) then
    raise exception 'Only a coach of this workspace can ask.' using errcode = '42501';
  end if;
  return query
  select m.user_id from public.workspace_members m
  where m.workspace_id = p_workspace_id and m.role = 'client'
    and m.user_id = any (coalesce(p_client_ids, '{}'))
    and private.client_needs_update(m.user_id);
end;
$$;
revoke execute on function public.clients_needing_update(uuid, uuid[]) from public, anon, service_role;
grant execute on function public.clients_needing_update(uuid, uuid[]) to authenticated;

-- 5. A log's AMRAP score and clock ------------------------------------------------------------------------------------
-- Called by private.save_workout_log_as after a save was applied (the client's or their coach's). For each block of
-- the doc: no "amrap" key, or null, keeps what is stored (older builds); otherwise it is checked as PR 2's AmrapLog and
-- the log refine (amrapStateProblems, amrapLogRepsOver: plan reps per round at most 100) do, and stored (the clock
-- with only its known keys). Anything wrong refuses the whole save (23514).
create function private.apply_log_amrap(p_log_id uuid, p_client uuid, p_blocks jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_block jsonb;
  v_am jsonb;
  v_state jsonb;
  v_lap jsonb;
  v_key text;
  v_seconds integer;
  v_full bigint;
  v_count integer;
  v_rounds integer;
  v_last bigint;
  v_blank boolean;
  v_clean jsonb;
begin
  if jsonb_typeof(p_blocks) is distinct from 'array' then
    return;
  end if;
  for v_block in select value from jsonb_array_elements(p_blocks) loop
    continue when jsonb_typeof(v_block) is distinct from 'object' or coalesce(jsonb_typeof(v_block -> 'amrap'), 'null') = 'null';
    v_am := v_block -> 'amrap';
    if jsonb_typeof(v_am) <> 'object' then
      raise exception 'The AMRAP can''t be read.' using errcode = '23514';
    end if;
    if not private.amrap_whole(v_am -> 'seconds', 60, 7200) then
      raise exception 'Set the AMRAP time (1 to 120 minutes).' using errcode = '23514';
    end if;
    v_seconds := (v_am ->> 'seconds')::numeric::integer;
    v_full := v_seconds * 1000::bigint;
    if not private.amrap_name_ok(v_am -> 'name') then
      raise exception 'An AMRAP name is 1 to 100 characters.' using errcode = '23514';
    end if;
    if coalesce(jsonb_typeof(v_am -> 'rounds'), 'null') <> 'null' and not private.amrap_whole(v_am -> 'rounds', 0, 500) then
      raise exception 'Rounds are 0 to 500.' using errcode = '23514';
    end if;
    v_rounds := case when jsonb_typeof(v_am -> 'rounds') = 'number' then (v_am ->> 'rounds')::numeric::integer end;

    -- The block, as the log refine checks it.
    if v_block ->> 'kind' = 'choice' then
      raise exception 'A pick-one group can''t be an AMRAP.' using errcode = '23514';
    end if;
    v_count := case when jsonb_typeof(v_block -> 'exercises') = 'array' then jsonb_array_length(v_block -> 'exercises') else 0 end;
    if v_count > 8 then
      raise exception 'An AMRAP holds at most 8 exercises.' using errcode = '23514';
    end if;
    if exists (select 1 from jsonb_array_elements(case when v_count > 0 then v_block -> 'exercises' else '[]' end) e
        where case when jsonb_typeof(e.value -> 'sets') = 'array' then jsonb_array_length(e.value -> 'sets') else 0 end <> 1) then
      raise exception 'Each AMRAP exercise has one set.' using errcode = '23514';
    end if;
    if exists (select 1 from jsonb_array_elements(case when v_count > 0 then v_block -> 'exercises' else '[]' end) e
        cross join lateral (select e.value -> 'sets' -> 0 -> 'target' as t) x
        where case when jsonb_typeof(x.t -> 'repsMin') = 'number' then (x.t ->> 'repsMin')::numeric > 100
                   when jsonb_typeof(x.t -> 'repsMax') = 'number' then (x.t ->> 'repsMax')::numeric > 100
                   else false end) then
      raise exception 'Set the reps per round (1 to 100).' using errcode = '23514';
    end if;

    -- The clock (null: none yet, or logged in person; then rounds are free).
    v_state := v_am -> 'state';
    v_clean := null;
    if coalesce(jsonb_typeof(v_state), 'null') <> 'null' then
      if jsonb_typeof(v_state) <> 'object' then
        raise exception 'The AMRAP clock can''t be read.' using errcode = '23514';
      end if;
      foreach v_key in array array['startedAt', 'runAt', 'endedAt', 'savedAt'] loop
        if not (v_state ? v_key)
           or (jsonb_typeof(v_state -> v_key) <> 'null' and not private.amrap_whole(v_state -> v_key, 0, null)) then
          raise exception 'The AMRAP clock can''t be read.' using errcode = '23514';
        end if;
      end loop;
      if not private.amrap_whole(v_state -> 'bankedMs', 0, 7200000) then
        raise exception 'The AMRAP clock can''t be read.' using errcode = '23514';
      end if;
      if (v_state ->> 'bankedMs')::numeric > v_full then
        raise exception 'The clock is past the end.' using errcode = '23514';
      end if;
      if jsonb_typeof(v_state -> 'laps') is distinct from 'array' or jsonb_array_length(v_state -> 'laps') > 500 then
        raise exception 'The AMRAP clock can''t be read.' using errcode = '23514';
      end if;
      if not (v_state ? 'roundReps')
         or (jsonb_typeof(v_state -> 'roundReps') <> 'null' and not private.amrap_reps_ok(v_state -> 'roundReps', v_count)) then
        raise exception 'Reps per round need one number per exercise (1 to 100).' using errcode = '23514';
      end if;
      v_last := -1;
      v_blank := false;
      for v_lap in select value from jsonb_array_elements(v_state -> 'laps') loop
        if jsonb_typeof(v_lap) is distinct from 'object' or not (v_lap ? 'ms')
           or not private.amrap_reps_ok(v_lap -> 'reps', v_count) then
          raise exception 'A round''s reps need one number per exercise (1 to 100).' using errcode = '23514';
        end if;
        if jsonb_typeof(v_lap -> 'ms') = 'null' then
          v_blank := true;
          continue;
        end if;
        if not private.amrap_whole(v_lap -> 'ms', 0, 7200000) then
          raise exception 'The AMRAP clock can''t be read.' using errcode = '23514';
        end if;
        if v_blank then
          raise exception 'A round with a time must come before the rounds added by hand.' using errcode = '23514';
        end if;
        if (v_lap ->> 'ms')::numeric::bigint <= v_last then
          raise exception 'Round times must rise.' using errcode = '23514';
        end if;
        if (v_lap ->> 'ms')::numeric::bigint > v_full then
          raise exception 'A round time is past the end.' using errcode = '23514';
        end if;
        v_last := (v_lap ->> 'ms')::numeric::bigint;
      end loop;
      -- In brackets: PL/pgSQL ends an IF condition at the first bare THEN, and the CASE has one.
      if (case when jsonb_typeof(v_state -> 'startedAt') = 'null' then jsonb_array_length(v_state -> 'laps') > 0
              else v_rounds is distinct from jsonb_array_length(v_state -> 'laps') end) then
        raise exception 'The rounds must match the rounds done.' using errcode = '23514';
      end if;
      v_clean := jsonb_build_object('startedAt', v_state -> 'startedAt', 'runAt', v_state -> 'runAt',
        'bankedMs', v_state -> 'bankedMs',
        'laps', (select coalesce(jsonb_agg(jsonb_build_object('ms', l.value -> 'ms', 'reps', l.value -> 'reps') order by l.ord),
            '[]'::jsonb)
          from jsonb_array_elements(v_state -> 'laps') with ordinality l(value, ord)),
        'roundReps', v_state -> 'roundReps', 'endedAt', v_state -> 'endedAt', 'savedAt', v_state -> 'savedAt');
    end if;

    update public.log_blocks b
    set amrap_seconds = v_seconds,
      amrap_name = nullif(private.amrap_trim(v_am ->> 'name'), ''),
      amrap_rounds = v_rounds,
      amrap_state = v_clean
    where b.id = (v_block ->> 'id')::uuid and b.log_id = p_log_id and b.client_id = p_client
      and (b.amrap_seconds, b.amrap_name, b.amrap_rounds, b.amrap_state)
        is distinct from (v_seconds, nullif(private.amrap_trim(v_am ->> 'name'), ''), v_rounds::smallint, v_clean);
  end loop;
end;
$$;
revoke execute on function private.apply_log_amrap(uuid, uuid, jsonb) from public, anon, authenticated, service_role;

-- 8. save_workout -------------------------------------------------------------------------------------------
-- From 20261208500000_exercise_metrics_choice.sql; changes marked 20261229400200 or AMRAP.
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
  -- AMRAP (20261229400200): the block's time and name; a doc without the "amrap" key keeps what the block has.
  v_am_seconds integer;
  v_am_name text;
  v_amrap_block uuid;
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
    -- AMRAP: an object with a whole number of seconds (1 to 120 minutes) and a name of 1 to 100 characters or null; null
    -- or no key is a normal block (no key keeps a stored one). The rest is checked on the stored rows after the writes.
    if jsonb_typeof(v_block -> 'amrap') is distinct from 'null' and v_block ? 'amrap' then
      -- (Inline: save_workout runs as the coach, who has no access to the private schema.)
      -- The CASE is in brackets: PL/pgSQL ends an IF condition at the first bare THEN.
      if jsonb_typeof(v_block -> 'amrap') <> 'object'
         or (case when jsonb_typeof(v_block -> 'amrap' -> 'seconds') = 'number'
              then (v_block -> 'amrap' ->> 'seconds')::numeric <> trunc((v_block -> 'amrap' ->> 'seconds')::numeric)
                or (v_block -> 'amrap' ->> 'seconds')::numeric not between 60 and 7200
              else true end) then
        raise exception 'Set the AMRAP time (1 to 120 minutes).' using errcode = '23514';
      end if;
      if coalesce(jsonb_typeof(v_block -> 'amrap' -> 'name'), 'null') <> 'null'
         and (jsonb_typeof(v_block -> 'amrap' -> 'name') <> 'string'
           or char_length(regexp_replace(v_block -> 'amrap' ->> 'name', '^[[:space:]]+|[[:space:]]+$', '', 'g'))
             not between 1 and 100) then
        raise exception 'An AMRAP name is 1 to 100 characters.' using errcode = '23514';
      end if;
      if v_block ->> 'kind' = 'choice' then
        raise exception 'A pick-one group can''t be an AMRAP.' using errcode = '23514';
      end if;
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
    if v_block ? 'amrap' then
      v_am_seconds := case when jsonb_typeof(v_block -> 'amrap') = 'object'
        then (v_block -> 'amrap' ->> 'seconds')::numeric::integer end;
      v_am_name := case when v_am_seconds is not null then regexp_replace(v_block -> 'amrap' ->> 'name', '^[[:space:]]+|[[:space:]]+$', '', 'g') end;
    else
      -- A doc from before AMRAP (an old tab): the block keeps its time and name.
      select b.amrap_seconds, b.amrap_name into v_am_seconds, v_am_name
      from public.workout_blocks b where b.id = v_block_id and b.workout_id = v_workout_id;
    end if;

    insert into public.workout_blocks (id, workout_id, position, kind, section_id, section_name, amrap_seconds, amrap_name)
    values (v_block_id, v_workout_id, v_block_pos, (v_block ->> 'kind')::public.block_kind, v_section_id,
      (select btrim(s.value ->> 'name') from jsonb_array_elements(v_sections) s
        where s.value ->> 'id' = v_block ->> 'sectionId' limit 1), v_am_seconds, v_am_name)
    on conflict (id) do update set position = excluded.position, kind = excluded.kind,
        section_id = excluded.section_id, section_name = excluded.section_name,
        amrap_seconds = excluded.amrap_seconds, amrap_name = excluded.amrap_name
      where public.workout_blocks.workout_id = excluded.workout_id
        and (public.workout_blocks.position, public.workout_blocks.kind, public.workout_blocks.section_id,
             public.workout_blocks.section_name, public.workout_blocks.amrap_seconds, public.workout_blocks.amrap_name)
          is distinct from (excluded.position, excluded.kind, excluded.section_id, excluded.section_name,
             excluded.amrap_seconds, excluded.amrap_name);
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
      -- The library kind is the one newer builds track (tracking_type_v2 when set: Suitcase Carry is Weight · Distance).
      -- Any pick of Weight / Reps / Time / Distance that has a type is kept; cardio exercises keep their kind.
      select coalesce(e.tracking_type_v2, e.tracking_type) into v_lib
      from public.exercises e where e.id = (v_ex ->> 'exerciseId')::uuid;
      v_override := case
        when v_lib is null or v_lib in ('cardio', 'cardio_incline', 'cardio_level') or v_ex ->> 'trackingType' is null
          or v_ex ->> 'trackingType' not in ('weight_reps', 'reps', 'time', 'weight_time', 'weight', 'reps_time',
            'weight_reps_time', 'distance', 'weight_distance')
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

  -- AMRAP blocks as stored now (a doc without the key may have kept one): the rules of the shared WorkoutDoc.
  for v_amrap_block in
    select b.id from public.workout_blocks b where b.workout_id = v_workout_id and b.amrap_seconds is not null
  loop
    if (select count(*) from public.workout_exercises e where e.block_id = v_amrap_block) not between 1 and 8 then
      raise exception 'An AMRAP holds 1 to 8 exercises.' using errcode = '23514';
    end if;
    if exists (select 1 from public.workout_exercises e where e.block_id = v_amrap_block
        and (select count(*) from public.workout_sets s where s.workout_exercise_id = e.id) <> 1) then
      raise exception 'Each AMRAP exercise has one set.' using errcode = '23514';
    end if;
    if exists (select 1 from public.workout_exercises e join public.workout_sets s on s.workout_exercise_id = e.id
        where e.block_id = v_amrap_block
          and (coalesce(s.target_reps_min, s.target_reps_max) is null or coalesce(s.target_reps_min, s.target_reps_max) > 100
            or s.target_reps_min <> s.target_reps_max)) then
      raise exception 'Set the reps per round (1 to 100).' using errcode = '23514';
    end if;
    if exists (select 1 from public.workout_exercises e join public.workout_substitutes x on x.workout_exercise_id = e.id
        where e.block_id = v_amrap_block) then
      raise exception 'An AMRAP''s exercises can''t have substitutes.' using errcode = '23514';
    end if;
  end loop;

  return v_workout_id;
end;
$$;

-- 9. copy_workout_children -------------------------------------------------------------------------------------------
-- From 20261202120100_cardio_logging.sql; changes marked 20261229400200 or AMRAP.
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
    insert into public.workout_blocks (id, workout_id, position, kind, section_id, section_name, amrap_seconds, amrap_name)
    select m.new_id, p_target, b.position, b.kind, b.section_id, b.section_name, b.amrap_seconds, b.amrap_name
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

-- 10. workout_content_hash -------------------------------------------------------------------------------------------
-- From 20261202120100_cardio_logging.sql; changes marked 20261229400200 or AMRAP.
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
    ))
    -- AMRAP time and name (20261229400200), only when set: a workout without one hashes as it did before.
    || case when b.amrap_seconds is not null then jsonb_build_array('amrap', b.amrap_seconds, b.amrap_name)
         else '[]'::jsonb end order by b.position), '[]'::jsonb)
    from public.workout_blocks b where b.workout_id = w.id
  ))::text)
  from public.workouts w where w.id = p_workout;
$$;
revoke execute on function public.workout_content_hash(uuid) from public, anon, authenticated;

-- 11. award_inputs -------------------------------------------------------------------------------------------
-- From 20261224150000_award_inputs_swap_marks.sql; changes marked 20261229400200 or AMRAP.
create or replace function public.award_inputs(p_log_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'log', jsonb_build_object('id', t.id, 'client_id', t.client_id, 'workspace_id', t.workspace_id,
      'status', t.status, 'revision', t.revision,
      -- The coach logged it in an in-person session (whoever holds the log at the finish is not the client).
      'coach_logged', t.logged_by is not null and t.logged_by <> t.client_id,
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
    -- Whether sticker set 2 may be granted (see sticker_set2_on above).
    'sticker_set2', public.sticker_set2_on(),
    -- The seasonal stickers already given, with their season year (once per year).
    'season_awards', coalesce((select jsonb_agg(jsonb_build_object('key', a.result #>> '{specials,0}',
        'year', (a.result ->> 'seasonYear')::integer))
      from public.awards a
      where a.client_id = t.client_id and a.workspace_id = t.workspace_id
        and jsonb_typeof(a.result -> 'seasonYear') = 'number' and a.result #>> '{specials,0}' is not null), '[]'::jsonb),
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
                'tracking_type', e.tracking_type, 'each_side', e.each_side, 'weight_per_side', e.weight_per_side, 'tempo', e.tempo,
                -- The sets done on another exercise before a swap. See the header.
                'swapped_from', (
                  select jsonb_build_object('exerciseId', e.swapped_from -> 'exerciseId',
                    'exerciseName', e.swapped_from -> 'exerciseName', 'trackingType', e.swapped_from -> 'trackingType',
                    'swappedFromExerciseId', e.swapped_from -> 'swappedFromExerciseId', 'sets', '[]'::jsonb,
                    'done', jsonb_agg(jsonb_build_object('setId', s.id, 'exerciseId', m.on_exercise,
                      'completedAt', s.completed_at) order by s.position))
                  from public.log_sets s
                  cross join lateral (
                    select d ->> 'exerciseId' as on_exercise
                    from jsonb_array_elements(case when jsonb_typeof(e.swapped_from -> 'done') = 'array'
                      then e.swapped_from -> 'done' else '[]'::jsonb end) d
                    where case when d ->> 'setId' = s.id::text and pg_input_is_valid(d ->> 'exerciseId', 'uuid')
                        and pg_input_is_valid(d ->> 'completedAt', 'timestamptz')
                      then (d ->> 'exerciseId')::uuid <> e.exercise_id and (d ->> 'completedAt')::timestamptz = s.completed_at
                      else false end
                    limit 1
                  ) m
                  where s.log_exercise_id = e.id and s.completed_at is not null
                  having count(*) > 0),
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
            ), '[]'::jsonb))
            -- AMRAP (20261229400200): the block's time, name and score, only on an AMRAP block, so every other block
            -- reads exactly as before. Never the clock (amrap_state, up to 40 KB a block): no award reads it.
            || case when b.amrap_seconds is not null then jsonb_build_object('amrap_seconds', b.amrap_seconds,
                 'amrap_name', b.amrap_name, 'amrap_rounds', b.amrap_rounds)
               else '{}'::jsonb end order by b.position)
          from public.log_blocks b where b.log_id = l.id
        ), '[]'::jsonb)) order by l.finished_at, l.id)
      from public.workout_logs l
      where l.client_id = t.client_id and l.workspace_id = t.workspace_id and l.status = 'completed'
    ), '[]'::jsonb))
  from public.workout_logs t where t.id = p_log_id;
$$;
revoke execute on function public.award_inputs(uuid) from public, anon, authenticated;
grant execute on function public.award_inputs(uuid) to service_role;

-- 12. last_results -------------------------------------------------------------------------------------------
-- From 20261229140000_last_results_plan_weight.sql (on main: target_weight_kg column); changes marked 20261229400200.
create or replace function public.last_results(p_exercise_ids uuid[])
returns table (exercise_id uuid, finished_at timestamptz, set_type public.set_type, actual_reps smallint,
  actual_weight_kg numeric, actual_duration_s integer, actual_distance_m numeric, "position" smallint,
  actual_incline_pct numeric, actual_level smallint, target_weight_kg numeric)
language sql stable security invoker set search_path = '' as $$
  with latest as (
    select distinct on (le.exercise_id) le.exercise_id, l.id as log_id, l.finished_at
    from public.log_exercises le
    join public.workout_logs l on l.id = le.log_id
    where le.exercise_id = any (p_exercise_ids)
      and le.client_id = (select auth.uid())
      and l.client_id = (select auth.uid())
      and l.status = 'completed'
      and exists (select 1 from public.log_sets s where s.log_exercise_id = le.id and s.completed_at is not null
        and not public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at))
      -- Not an AMRAP's sets (20261229400200): one set of 70 pull-ups is a score, not a "last time".
      and not exists (select 1 from public.log_blocks ab where ab.id = le.block_id and ab.amrap_seconds is not null)
    order by le.exercise_id, l.finished_at desc, l.id
  )
  select latest.exercise_id, latest.finished_at, s.set_type, s.actual_reps, s.actual_weight_kg,
    s.actual_duration_s, s.actual_distance_m, s.position, s.actual_incline_pct, s.actual_level,
    s.target_weight_kg
  from latest
  join public.log_exercises le on le.log_id = latest.log_id and le.exercise_id = latest.exercise_id
  join public.log_blocks b on b.id = le.block_id and b.amrap_seconds is null
  join public.log_sets s on s.log_exercise_id = le.id and s.completed_at is not null
    and not public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at)
  order by latest.exercise_id, b.position, le.position, s.position;
$$;

revoke execute on function public.last_results(uuid[]) from public, anon;
grant execute on function public.last_results(uuid[]) to authenticated;

-- 13. coach_last_results -------------------------------------------------------------------------------------------
-- From 20261229140000_last_results_plan_weight.sql (on main: target_weight_kg column); changes marked 20261229400200.
create or replace function public.coach_last_results(p_client_id uuid, p_exercise_ids uuid[])
returns table (exercise_id uuid, finished_at timestamptz, set_type public.set_type, actual_reps smallint,
  actual_weight_kg numeric, actual_duration_s integer, actual_distance_m numeric, "position" smallint, target_weight_kg numeric)
language sql stable security invoker set search_path = '' as $$
  with latest as (
    select distinct on (le.exercise_id) le.exercise_id, l.id as log_id, l.finished_at
    from public.log_exercises le
    join public.workout_logs l on l.id = le.log_id
    where le.exercise_id = any (p_exercise_ids)
      and le.client_id = p_client_id
      and l.client_id = p_client_id
      and l.status = 'completed'
      and exists (select 1 from public.log_sets s where s.log_exercise_id = le.id and s.completed_at is not null
        and not public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at))
      -- Not an AMRAP's sets (20261229400200): one set of 70 pull-ups is a score, not a "last time".
      and not exists (select 1 from public.log_blocks ab where ab.id = le.block_id and ab.amrap_seconds is not null)
    order by le.exercise_id, l.finished_at desc, l.id
  )
  select latest.exercise_id, latest.finished_at, s.set_type, s.actual_reps, s.actual_weight_kg,
    s.actual_duration_s, s.actual_distance_m, s.position, s.target_weight_kg
  from latest
  join public.log_exercises le on le.log_id = latest.log_id and le.exercise_id = latest.exercise_id
  join public.log_blocks b on b.id = le.block_id and b.amrap_seconds is null
  join public.log_sets s on s.log_exercise_id = le.id and s.completed_at is not null
    and not public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at)
  order by latest.exercise_id, b.position, le.position, s.position;
$$;

revoke execute on function public.coach_last_results(uuid, uuid[]) from public, anon;
grant execute on function public.coach_last_results(uuid, uuid[]) to authenticated;

-- 14. progression_history -------------------------------------------------------------------------------------------
-- From 20261224190000_last_time_after_swap.sql; changes marked 20261229400200 or AMRAP.
create or replace function public.progression_history(p_workout_id uuid, p_exercise_ids uuid[])
returns table (exercise_id uuid, session integer, set_type public.set_type, completed boolean,
  actual_reps smallint, actual_weight_kg numeric, primary_muscles text[])
language sql stable security definer set search_path = '' as $$
  with wk as (
    select w.id, w.workspace_id, w.client_id
    from public.workouts w
    join public.program_assignments a on a.id = w.assignment_id
    join public.programs p on p.id = a.program_id
    where w.id = p_workout_id
      and w.client_id is not null
      and p.auto_progression
      and (public.is_coach_of(w.workspace_id)
        or (w.client_id = (select auth.uid()) and public.is_client_in(w.workspace_id, w.client_id)))
  ),
  done as (
    -- Exercises of a log with at least one set done on them: the sessions that count.
    select le.id as log_exercise_id, le.exercise_id, l.id as log_id, l.finished_at
    from wk
    join public.workout_logs l on l.client_id = wk.client_id and l.workspace_id = wk.workspace_id
    join public.log_exercises le on le.log_id = l.id
    where l.status = 'completed'
      and l.workout_id is distinct from wk.id
      and l.finished_at >= now() - interval '8 weeks'
      and le.exercise_id = any (p_exercise_ids)
      -- Not an AMRAP's sets (20261229400200): one set of 70 pull-ups is a score, not a "last time".
      and not exists (select 1 from public.log_blocks ab where ab.id = le.block_id and ab.amrap_seconds is not null)
      and exists (select 1 from public.log_sets s where s.log_exercise_id = le.id and s.completed_at is not null
        and not public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at))
  ),
  ranked as (
    select x.exercise_id, x.log_id,
      row_number() over (partition by x.exercise_id order by x.finished_at desc, x.log_id) as session
    from (select distinct d.exercise_id, d.log_id, d.finished_at from done d) x
  )
  select r.exercise_id, r.session::integer, s.set_type, s.completed_at is not null and not o.other,
    case when not o.other then s.actual_reps end, case when not o.other then s.actual_weight_kg end, e.primary_muscles
  from ranked r
  join done d on d.log_id = r.log_id and d.exercise_id = r.exercise_id
  join public.log_exercises le on le.id = d.log_exercise_id
  join public.log_blocks b on b.id = le.block_id and b.amrap_seconds is null
  join public.log_sets s on s.log_exercise_id = le.id
  cross join lateral (select public.log_set_on_other_exercise(le.exercise_id, le.swapped_from, s.id, s.completed_at) as other) o
  join public.exercises e on e.id = r.exercise_id
  where r.session <= 2
  order by r.exercise_id, r.session, b.position, le.position, s.position;
$$;
revoke execute on function public.progression_history(uuid, uuid[]) from public, anon;
grant execute on function public.progression_history(uuid, uuid[]) to authenticated;

-- 15. private.save_workout_log_as -------------------------------------------------------------------------------------------
-- From 20261229130000_client_added_workouts.sql (rest day's step kept); changes marked 20261229400200 or AMRAP.
create or replace function private.save_workout_log_as(p_doc jsonb, p_client uuid, p_logger uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  v_result := private.save_workout_log_tree_as(p_doc, p_client, p_logger);
  -- AMRAP (20261229400200): each block's score and clock, after a save that was applied, whoever logs (the client or
  -- their coach). A block without the "amrap" key, or with null, keeps the stored one.
  if coalesce((v_result ->> 'applied')::boolean, false) then
    perform private.apply_log_amrap((p_doc ->> 'id')::uuid, p_client, p_doc -> 'blocks');
  end if;
  -- Only the client's own save carries a swap (the coach website never sends one, and would not be the one swapping).
  if coalesce((v_result ->> 'applied')::boolean, false) and p_doc ? 'swap' and p_logger = p_client then
    perform private.apply_log_swap((p_doc ->> 'id')::uuid, p_client, p_doc -> 'swap');
  end if;
  -- The same for a workout the client added to a rest day (20261229130000, kept as it is).
  if coalesce((v_result ->> 'applied')::boolean, false) and p_doc ? 'addedWorkoutId' and p_logger = p_client then
    perform private.link_added_workout((p_doc ->> 'id')::uuid, p_client, p_doc -> 'addedWorkoutId');
  end if;
  return v_result;
end;
$$;
revoke execute on function private.save_workout_log_as(jsonb, uuid, uuid) from public, anon, authenticated, service_role;
