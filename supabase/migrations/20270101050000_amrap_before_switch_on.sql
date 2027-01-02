-- AMRAP, the fixes needed before app_config.amrap_enabled is turned on (it stays off here). Additive: functions and
-- triggers only; no column changed, no row written.
--   1. Shape: save_workout checks an AMRAP block, but a coach may also write the plan tables directly (their own rows,
--      under RLS). A plan a phone can't read must not get in that way either, so the same rules are now checked on the
--      tables themselves, at commit (a save writes a block before its exercises and sets).
--   2. Live Sync: refreshing a client's copy deletes and rewrites its blocks, so an AMRAP the client ALREADY had looked
--      like a new one to private.amrap_client_check. With one client on an old phone, every later edit of that workout
--      was refused for the coach, a renamed workout too. Refreshing a copy that had at least as many AMRAP blocks is
--      now allowed, as editing such a workout is. A NEW AMRAP for an old phone is still refused (amrap.md, section 2).
--   3. correct_workout_log refuses AMRAP sets: it changes totals, not rounds, and the two would disagree.
--
-- Replaced functions, each from its newest body (marked 20270101050000 where changed, everything else as in the source):
--   private.amrap_client_check   20261229400200_amrap.sql
--   public.live_sync_program     20261218400000_live_sync_no_add_beside_kept.sql
--   public.correct_workout_log   20261105000800_log_functions.sql

set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- Creating the triggers locks the four plan tables against writes. workouts first, as a save takes it first; then the
-- tables in the order a save writes them. In a do block: "lock table" alone needs an explicit transaction.
do $$ begin
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%); refusing to run without it', current_setting('lock_timeout');
  end if;
  lock table public.workouts in exclusive mode;
  lock table public.workout_blocks, public.workout_exercises, public.workout_sets, public.workout_substitutes
    in share row exclusive mode;
end $$;

-- 1. An AMRAP block's shape -----------------------------------------------------------------------------------------
-- What is wrong with a block, or null (not an AMRAP, or a good one). The rules and words of save_workout.
create function private.amrap_block_problem(p_block uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when b.amrap_name is not null and private.amrap_trim(b.amrap_name) = '' then 'An AMRAP name is 1 to 100 characters.'
    when (select count(*) from public.workout_exercises e where e.block_id = b.id) not between 1 and 8
      then 'An AMRAP holds 1 to 8 exercises.'
    when exists (select 1 from public.workout_exercises e where e.block_id = b.id
        and (select count(*) from public.workout_sets s where s.workout_exercise_id = e.id) <> 1)
      then 'Each AMRAP exercise has one set.'
    when exists (select 1 from public.workout_exercises e join public.workout_sets s on s.workout_exercise_id = e.id
        where e.block_id = b.id
          and (coalesce(s.target_reps_min, s.target_reps_max) is null
            or coalesce(s.target_reps_min, s.target_reps_max) not between 1 and 100
            or s.target_reps_min <> s.target_reps_max))
      then 'Set the reps per round (1 to 100).'
    when exists (select 1 from public.workout_exercises e join public.workout_substitutes x on x.workout_exercise_id = e.id
        where e.block_id = b.id)
      then 'An AMRAP''s exercises can''t have substitutes.'
  end
  from public.workout_blocks b where b.id = p_block and b.amrap_seconds is not null;
$$;
revoke execute on function private.amrap_block_problem(uuid) from public, anon, authenticated, service_role;

-- Definer: it must see the whole block whoever writes, and the writer can't call the private helpers.
create function private.amrap_shape_check() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_block uuid;
  v_problem text;
begin
  if tg_table_name = 'workout_blocks' then
    v_block := new.id;
  elsif tg_table_name = 'workout_exercises' then
    v_block := case when tg_op = 'DELETE' then old.block_id else new.block_id end;
  else -- workout_sets, workout_substitutes; no exercise any more: its own delete is checked above
    select e.block_id into v_block from public.workout_exercises e
    where e.id = case when tg_op = 'DELETE' then old.workout_exercise_id else new.workout_exercise_id end;
  end if;
  -- One writer at a time per AMRAP block: two saves that are each fine could be wrong together. The check after it is
  -- a new statement, so it sees what the other one committed. An ordinary block (or a deleted one) ends here.
  perform 1 from public.workout_blocks b where b.id = v_block and b.amrap_seconds is not null for no key update;
  if not found then
    return null;
  end if;
  v_problem := private.amrap_block_problem(v_block);
  if v_problem is not null then
    raise exception '%', v_problem using errcode = '23514';
  end if;
  return null;
end;
$$;
revoke execute on function private.amrap_shape_check() from public, anon, authenticated, service_role;

-- A row can't move to another block or exercise (no update grant on those columns), so only the current parent counts.
create constraint trigger workout_blocks_amrap_shape
  after insert or update of amrap_seconds, amrap_name on public.workout_blocks
  deferrable initially deferred for each row when (new.amrap_seconds is not null)
  execute function private.amrap_shape_check();
create constraint trigger workout_exercises_amrap_shape
  after insert or delete on public.workout_exercises
  deferrable initially deferred for each row execute function private.amrap_shape_check();
create constraint trigger workout_sets_amrap_shape
  after insert or delete or update of target_reps_min, target_reps_max on public.workout_sets
  deferrable initially deferred for each row execute function private.amrap_shape_check();
create constraint trigger workout_substitutes_amrap_shape
  after insert on public.workout_substitutes
  deferrable initially deferred for each row execute function private.amrap_shape_check();

-- No screen has written an AMRAP yet, so none should be stored wrong. If one is, stop: it has to be looked at.
do $$
declare
  v_bad integer;
begin
  select count(*) into v_bad from public.workout_blocks b
  where b.amrap_seconds is not null and private.amrap_block_problem(b.id) is not null;
  if v_bad > 0 then
    raise exception '% stored AMRAP block(s) have a wrong shape; fix them before this migration', v_bad;
  end if;
end $$;

-- 2. Live Sync and an AMRAP the client already has --------------------------------------------------------------------
-- caltracker.amrap_refresh names the copy Live Sync is rewriting; only live_sync_program sets it, for that one step
-- (API callers can't set a setting, as with caltracker.system_write).
create or replace function private.amrap_client_check() returns trigger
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
  -- 20270101050000: Live Sync rewriting a copy that already had its AMRAPs.
  if new.workout_id::text = current_setting('caltracker.amrap_refresh', true) then
    return null;
  end if;
  if private.client_needs_update(new.client_id) then
    raise exception 'This client needs to update their app before they can get an AMRAP.'
      using errcode = '55000', hint = 'client_needs_update', detail = new.client_id::text;
  end if;
  return null;
end;
$$;

create or replace function public.live_sync_program(p_program_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_program public.programs%rowtype;
  v_assignment record;
  v_from date;
  v_until date;
  v_row record;
  v_skipped integer := 0;
  v_had_amrap boolean; -- 20270101050000
  v_prev text := coalesce(current_setting('caltracker.system_write', true), '');
begin
  select * into v_program from public.programs p where p.id = p_program_id;
  if not found or not v_program.live_sync then
    return 0;
  end if;

  perform set_config('caltracker.system_write', 'on', true);

  for v_assignment in
    select a.id, a.client_id, a.start_date, a.end_date, a.cancelled_on,
      public.client_today(a.client_id, a.workspace_id) as today,
      coalesce(public.client_zone(a.client_id, a.workspace_id), 'UTC') as zone
    from public.program_assignments a
    where a.program_id = p_program_id
      and a.workspace_id = v_program.workspace_id
      and exists (
        select 1 from public.workspace_members m
        where m.workspace_id = a.workspace_id and m.user_id = a.client_id and m.role = 'client'
      )
      -- Billing (step 4): a paused client's program is left as it is until they are active again.
      and private.coach_can_write_for(a.workspace_id, a.client_id)
    order by a.id
    for update of a
  loop
    continue when v_assignment.end_date < v_assignment.today
      or v_assignment.cancelled_on <= v_assignment.today;

    v_from := greatest(v_assignment.start_date, v_assignment.today);
    v_until := coalesce(v_assignment.cancelled_on - 1, 'infinity'::date);

    update public.program_assignments a set program_name = v_program.name, weeks = v_program.weeks
    where a.id = v_assignment.id and (a.program_name, a.weeks) is distinct from (v_program.name, v_program.weeks);

    for v_row in
      with lib as materialized (
        select x.id, public.workout_content_hash(x.id) as hash
        from (
          select distinct w.id
          from public.program_workouts pw
          join public.workouts w on w.id = pw.workout_id and w.client_id is null
            and w.workspace_id = v_program.workspace_id
          where pw.program_id = p_program_id and pw.week <= v_program.weeks
        ) x
      ), wanted as (
        select pw.workout_id as source, l.hash,
          v_assignment.start_date + ((pw.week - 1) * 7 + (pw.day - 1)) as on_date,
          row_number() over (
            partition by v_assignment.start_date + ((pw.week - 1) * 7 + (pw.day - 1)), pw.workout_id
            order by pw.position, pw.created_at, pw.id
          ) as n
        from public.program_workouts pw
        join lib l on l.id = pw.workout_id
        where pw.program_id = p_program_id and pw.week <= v_program.weeks
      ), copies as (
        select c.id, c.planned_on as on_date, c.scheduled_on, c.source_workout_id as source, c.source_hash,
          c.customised_at is not null as customised,
          exists (
            select 1 from public.workout_logs l
            where l.workout_id = c.id and l.status in ('in_progress', 'completed')
          ) as logged
        from public.workouts c
        where c.assignment_id = v_assignment.id and c.planned_on between v_from and v_until
      ), ranked as (
        select c.*, row_number() over (
          partition by c.on_date, c.source order by (c.customised or c.logged) desc, c.id
        ) as n
        from copies c
      ), joined as (
        select r.id as copy_id, r.scheduled_on, r.customised, r.logged, r.source_hash as copy_hash,
          x.source as want_source, x.hash as want_hash, coalesce(r.on_date, x.on_date) as day
        from ranked r
        full join (select * from wanted where on_date between v_from and v_until) x
          on x.on_date = r.on_date and x.source = r.source and x.n = r.n
      )
      select j.*,
        -- A day the client has already worked out: a started or done copy the program no longer has (by its program
        -- day), any started or done copy of this assignment on that day, or any started or done log of the client
        -- (planned or not) dated that day in their zone.
        bool_or(coalesce(j.logged, false) and j.want_source is null) over (partition by j.day)
          or exists (
            select 1 from public.workout_logs l
            left join public.workouts c on c.id = l.workout_id
            where l.client_id = v_assignment.client_id and l.status in ('in_progress', 'completed')
              and ((c.assignment_id = v_assignment.id and c.scheduled_on = j.day)
                or (coalesce(l.finished_at, l.started_at) at time zone v_assignment.zone)::date = j.day)
          ) as day_has_dropped_log,
        -- Today's workout stays as the client has it. When the program no longer has it there, nothing is added to
        -- today beside it, so the client never gets the old and the new one together.
        bool_or(j.copy_id is not null and j.want_source is null and j.day = v_assignment.today
          and j.scheduled_on = v_assignment.today)
          over (partition by j.day) as day_keeps_replaced,
        exists (
          select 1 from public.live_sync_tombstones t
          where t.assignment_id = v_assignment.id and t.planned_on = j.day and t.source_workout_id = j.want_source
        ) as tombstoned
      from joined j
      order by j.day, j.copy_id
    loop
      if v_row.copy_id is null then
        -- A program day to fill: not when the coach deleted it, or the client already worked out that day.
        if not v_row.tombstoned and not v_row.day_has_dropped_log and not v_row.day_keeps_replaced then
          perform public.copy_workout(v_row.want_source, v_assignment.client_id, v_row.day, v_assignment.id, null);
        end if;
      elsif v_row.want_source is null or v_row.copy_hash is distinct from v_row.want_hash then
        if v_row.logged or v_row.day <= v_assignment.today or v_row.scheduled_on <= v_assignment.today then
          null; -- started or done, or today: it stays as the client has it
        elsif v_row.customised then
          v_skipped := v_skipped + 1;
        else
          -- Lock the copy (a log being saved for it waits, or has committed), then check again in a new statement.
          perform 1 from public.workouts w where w.id = v_row.copy_id for update;
          if not exists (
            select 1 from public.workout_logs l
            where l.workout_id = v_row.copy_id and l.status in ('in_progress', 'completed')
          ) then
            if v_row.want_source is null then
              delete from public.workouts w where w.id = v_row.copy_id;
            else
              -- Refresh in place: the row (and anything linked to it) stays; its content is replaced.
              -- 20270101050000: no more AMRAP blocks than the copy has now, so none of them is new to the client.
              v_had_amrap := (select count(*) from public.workout_blocks b
                  where b.workout_id = v_row.want_source and b.amrap_seconds is not null)
                <= (select count(*) from public.workout_blocks b
                  where b.workout_id = v_row.copy_id and b.amrap_seconds is not null);
              delete from public.workout_blocks b where b.workout_id = v_row.copy_id;
              update public.workouts w set name = s.name, notes = s.notes, source_hash = v_row.want_hash
              from public.workouts s
              where w.id = v_row.copy_id and s.id = v_row.want_source;
              perform set_config('caltracker.amrap_refresh', case when v_had_amrap then v_row.copy_id::text else '' end, true);
              perform public.copy_workout_children(v_row.want_source, v_row.copy_id);
              perform set_config('caltracker.amrap_refresh', '', true);
            end if;
          end if;
        end if;
      end if;
    end loop;
  end loop;

  update public.programs p set live_synced_at = now(), live_sync_skipped = v_skipped where p.id = p_program_id;
  perform set_config('caltracker.system_write', v_prev, true);
  return v_skipped;
end;
$$;
revoke execute on function public.live_sync_program(uuid) from public, anon, authenticated;

-- 3. Corrections ------------------------------------------------------------------------------------------------------
create or replace function public.correct_workout_log(p_log_id uuid, p_sets jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_log public.workout_logs%rowtype;
  v_set jsonb;
  v_set_id uuid;
  v_count integer := 0;
begin
  select * into v_log from public.workout_logs l where l.id = p_log_id for update;
  if not found or not public.is_coach_of(v_log.workspace_id) then
    raise exception 'Only a coach of this workspace can correct a workout.' using errcode = '42501';
  end if;
  if v_log.status <> 'completed' then
    raise exception 'Only finished workouts can be corrected.' using errcode = '23514';
  end if;
  if jsonb_typeof(p_sets) is distinct from 'array' or jsonb_array_length(p_sets) = 0 then
    raise exception 'Nothing to correct.' using errcode = '23514';
  end if;

  for v_set in select value from jsonb_array_elements(p_sets) loop
    v_set_id := (v_set ->> 'id')::uuid;
    -- 20270101050000: an AMRAP's totals belong to its rounds.
    if exists (select 1 from public.log_sets s join public.log_exercises e on e.id = s.log_exercise_id
        join public.log_blocks b on b.id = e.block_id
        where s.id = v_set_id and s.log_id = p_log_id and b.amrap_seconds is not null) then
      raise exception 'An AMRAP''s reps can''t be corrected here.' using errcode = '23514';
    end if;
    if exists (select 1 from public.log_sets s where s.id = v_set_id and s.log_id = p_log_id and s.completed_at is null) then
      raise exception 'Only sets that were done can be corrected.' using errcode = '23514';
    end if;
    update public.log_sets s set
      actual_reps = case when v_set ? 'actualReps' then (v_set ->> 'actualReps')::smallint else s.actual_reps end,
      actual_weight_kg = case when v_set ? 'actualWeightKg' then (v_set ->> 'actualWeightKg')::numeric
        else s.actual_weight_kg end,
      actual_duration_s = case when v_set ? 'actualDurationS' then (v_set ->> 'actualDurationS')::integer
        else s.actual_duration_s end,
      actual_distance_m = case when v_set ? 'actualDistanceM' then (v_set ->> 'actualDistanceM')::numeric
        else s.actual_distance_m end
    where s.id = v_set_id and s.log_id = p_log_id;
    if not found then
      raise exception 'Row % belongs to another log.', v_set_id using errcode = '23514';
    end if;
    v_count := v_count + 1;
  end loop;

  update public.workout_logs l set corrected_at = now(), corrected_by = auth.uid() where l.id = p_log_id;
  return v_count;
end;
$$;
revoke execute on function public.correct_workout_log(uuid, jsonb) from public, anon, service_role;
grant execute on function public.correct_workout_log(uuid, jsonb) to authenticated;
