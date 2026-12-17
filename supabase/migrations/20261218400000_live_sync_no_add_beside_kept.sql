-- Live Sync: nothing is added to the client's today while today's workout is one the program no longer has there.
-- Before, replacing what is on today (a whole-day swap, or a slot replaced) kept the old workout and added the new
-- one: two workouts today. A pure addition still appears, and other days are unchanged. Removes adds only: no row is
-- changed or deleted, and copies already doubled stay as they are.
-- The function is 20261130610000_billing_rebalance.sql's with day_keeps_replaced added.

create or replace function public.live_sync_program(p_program_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_program public.programs%rowtype;
  v_assignment record;
  v_from date;
  v_until date;
  v_row record;
  v_skipped integer := 0;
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
              delete from public.workout_blocks b where b.workout_id = v_row.copy_id;
              update public.workouts w set name = s.name, notes = s.notes, source_hash = v_row.want_hash
              from public.workouts s
              where w.id = v_row.copy_id and s.id = v_row.want_source;
              perform public.copy_workout_children(v_row.want_source, v_row.copy_id);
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
