-- Automations: per-field inherit, UTC for clients with no time zone, check-in push exempt from the push caps.
-- Add-only (create or replace; no table, policy, grant or signature changes). Deploy: migration first; no app change.
-- 1. automation_effective: the client's own row overrides only the fields it sets (enabled, each param, each wording
--    field); a missing or empty field follows the all-clients row, then the built-in default (private.automation_defaults,
--    off, built-in text). Before, a client row replaced the all-clients row wholesale.
-- 2. No time zone (client and coaches): UTC, as E6 does. The tick no longer skips 'no_zone' and save_checkin_schedule
--    no longer refuses with 55000 / no_zone.
-- 3. The weekly check-in push ignores the daily / weekly cap (quiet hours still apply); other automation pushes keep it.
-- Unchanged: wording checks, quiet hours, dedupe keys, RLS, grants, search_path.

-- Drops null and empty-text fields: "not set", so the field follows the all-clients row.
create function private.automation_set_fields(p_obj jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  from jsonb_each(coalesce(p_obj, '{}'::jsonb)) e
  where e.value <> 'null'::jsonb and e.value <> '""'::jsonb;
$$;
revoke execute on function private.automation_set_fields(jsonb) from public, anon, authenticated, service_role;

create or replace function private.automation_effective(p_ws uuid, p_client uuid, p_key text,
  out enabled boolean, out params jsonb, out wording jsonb)
language sql stable set search_path = '' as $$
  select coalesce(own.enabled, base.enabled, false),
    private.automation_defaults(p_key) || private.automation_set_fields(base.params) || private.automation_set_fields(own.params),
    private.automation_set_fields(base.wording) || private.automation_set_fields(own.wording)
  from (select 1) one
  left join public.automation_settings own
    on own.workspace_id = p_ws and own.key = p_key and own.client_id = p_client
  left join public.automation_settings base
    on base.workspace_id = p_ws and base.key = p_key and base.client_id is null;
$$;

create or replace function public.save_checkin_schedule(p_workspace_id uuid, p_client_id uuid, p_template_id uuid,
  p_weekday integer, p_local_time time, p_every_weeks integer, p_enabled boolean) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_zone text;
  v_next timestamptz;
begin
  if v_uid is null or p_workspace_id is null or p_client_id is null
     or not public.is_coach_of(p_workspace_id)
     or p_workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or not public.is_client_in(p_workspace_id, p_client_id) then
    raise exception 'You cannot set check-ins for this client.' using errcode = '42501';
  end if;
  if private.is_paused(p_workspace_id, p_client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to change their check-ins.';
  end if;
  if p_weekday is null or p_weekday not between 1 and 7 then
    raise exception 'Choose a day.' using errcode = '22023', hint = 'bad_weekday';
  end if;
  if p_local_time is null or p_local_time not between time '08:00' and time '20:45'
     or extract(second from p_local_time) <> 0 or extract(minute from p_local_time)::integer % 15 <> 0 then
    raise exception 'Choose a time between 8:00 and 20:45, on the quarter hour.' using errcode = '22023', hint = 'bad_time';
  end if;
  if p_every_weeks is null or p_every_weeks not between 1 and 4 then
    raise exception 'Choose every 1 to 4 weeks.' using errcode = '22023', hint = 'bad_every';
  end if;
  if p_template_id is null or not exists (select 1 from public.form_templates t
                                          where t.id = p_template_id and t.workspace_id = p_workspace_id) then
    raise exception 'That form is not in your library.' using errcode = '22023', hint = 'bad_template';
  end if;
  -- No time zone known for the client (or their coach): UTC, as the tick does.
  v_zone := coalesce(public.client_zone(p_client_id, p_workspace_id), 'UTC');
  if coalesce(p_enabled, false) then
    v_next := private.checkin_next_run(v_zone, p_weekday, p_local_time, now());
  end if;

  insert into public.checkin_schedules (workspace_id, client_id, template_id, weekday, local_time, every_weeks, enabled,
    next_run_at, updated_by)
  values (p_workspace_id, p_client_id, p_template_id, p_weekday, p_local_time, p_every_weeks, coalesce(p_enabled, false),
    v_next, v_uid)
  on conflict on constraint checkin_schedules_one do update
    set template_id = excluded.template_id, weekday = excluded.weekday, local_time = excluded.local_time,
        every_weeks = excluded.every_weeks, enabled = excluded.enabled, next_run_at = excluded.next_run_at,
        updated_by = excluded.updated_by, updated_at = now();
  return v_next;
end;
$$;

create or replace function private.automation_record(p_ws uuid, p_client uuid, p_key text, p_dedupe text, p_zone text,
  p_now timestamptz, p_push boolean, p_push_type text, p_text jsonb, p_data jsonb, p_form uuid default null,
  p_workout uuid default null, p_skip text default null) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_run uuid;
  v_block text;
  v_push uuid;
begin
  insert into public.automation_runs (workspace_id, client_id, key, dedupe_key, status, reason, form_id, workout_id,
    title, body, created_at, updated_at)
  values (p_ws, p_client, p_key, p_dedupe, case when p_skip is null then 'triggered' else 'skipped' end, p_skip,
    p_form, p_workout, left(p_text ->> 'title', 60), left(p_text ->> 'body', 400), p_now, p_now)
  on conflict on constraint automation_runs_dedupe do nothing
  returning id into v_run;
  if v_run is null or p_skip is not null then
    return v_run;
  end if;
  if p_push then
    v_block := private.automation_push_block(p_client, p_zone, p_now);
    -- The weekly check-in is exempt from the push caps (quiet hours still apply).
    if v_block = 'cap' and p_key = 'checkin' then
      v_block := null;
    end if;
    if v_block is null then
      insert into public.push_outbox (user_id, workspace_id, type, group_key, data, not_before)
      values (p_client, p_ws, p_push_type, p_push_type || ':' || coalesce(p_form::text, v_run::text), p_data, p_now)
      returning id into v_push;
    end if;
  end if;
  update public.automation_runs
  set status = case when v_push is null then 'done' else 'delivered' end, reason = v_block,
      pushed = v_push is not null, push_id = v_push
  where id = v_run;
  return v_run;
end;
$$;

create or replace function private.automation_tick(p_now timestamptz default now()) returns jsonb
language plpgsql set search_path = '' as $$
declare
  s record;
  r record;
  c record;
  v_zone text;
  v_next timestamptz;
  v_skip text;
  v_form uuid;
  v_actor uuid;
  v_eff record;
  v_text jsonb;
  v_local timestamp;
  v_dedupe text;
  v_workout uuid;
  v_name text;
  v_last timestamptz;
  v_scan date;
  v_checkins integer := 0;
  v_reminders integer := 0;
  v_nudges integer := 0;
  v_errors integer := 0;
begin
  -- One tick at a time (pg_cron does not overlap a job, but a manual run could).
  if not pg_try_advisory_xact_lock(hashtextextended('automation_tick', 0)) then
    return jsonb_build_object('skipped', true);
  end if;

  -- A1-1 check-ins due. The next run is set first, from now, so a long outage never sends a backlog.
  for s in
    select * from public.checkin_schedules cs where cs.enabled and cs.next_run_at <= p_now
    order by cs.next_run_at for update skip locked
  loop
    v_zone := coalesce(public.client_zone(s.client_id, s.workspace_id), 'UTC');
    v_next := private.checkin_next_run(v_zone, s.weekday, s.local_time, p_now, s.every_weeks - 1);
    update public.checkin_schedules set next_run_at = v_next, last_run_at = p_now
    where id = s.id;
    begin
    v_dedupe := 'checkin:' || s.id || ':' || (s.next_run_at at time zone v_zone)::date;
    v_skip := case
      when not exists (select 1 from public.workspace_members m
                       where m.workspace_id = s.workspace_id and m.user_id = s.client_id and m.role = 'client')
        then 'not_client'
      when private.is_paused(s.workspace_id, s.client_id) then 'paused'
      when s.template_id is null or not exists (select 1 from public.form_templates t
                                                where t.id = s.template_id and t.workspace_id = s.workspace_id)
        then 'no_template'
    end;
    if v_skip is not null then
      perform private.automation_record(s.workspace_id, s.client_id, 'checkin', v_dedupe, v_zone, p_now, false, null,
        null, null, p_skip => v_skip);
      if v_skip = 'not_client' then
        -- A former client: switch the schedule off so it neither logs every week nor resumes silently on re-adding.
        update public.checkin_schedules set enabled = false, next_run_at = null where id = s.id;
      end if;
      continue;
    end if;
    if exists (select 1 from public.automation_runs x where x.dedupe_key = v_dedupe) then
      continue;
    end if;
    -- The coach who set it, else the workspace owner (the form's "from").
    v_actor := coalesce(
      (select m.user_id from public.workspace_members m where m.workspace_id = s.workspace_id
         and m.user_id = s.updated_by and m.role in ('owner', 'staff')),
      (select m.user_id from public.workspace_members m where m.workspace_id = s.workspace_id and m.role = 'owner' limit 1));
    insert into public.client_forms (workspace_id, client_id, filled_by, template_id, created_by)
    values (s.workspace_id, s.client_id, 'client', s.template_id, v_actor)
    returning id into v_form;
    perform private.automation_record(s.workspace_id, s.client_id, 'checkin', v_dedupe, v_zone, p_now, true,
      'checkin_sent', private.automation_text('checkin'),
      jsonb_build_object('actorName', coalesce(private.push_first_name(v_actor), ''), 'formId', v_form), v_form);
    v_checkins := v_checkins + 1;
    exception when others then
      v_errors := v_errors + 1;
      perform private.automation_error(s.workspace_id, s.client_id, 'checkin', p_now, sqlstate);
    end;
  end loop;

  -- A1-2 reminders: a check-in sent by the tick, still not submitted after the delay. Quiet hours wait (no row yet).
  for r in
    select run.workspace_id, run.client_id, run.form_id, run.created_at, f.status as form_status, f.created_by
    from public.automation_runs run
    join public.client_forms f on f.id = run.form_id
    where run.key = 'checkin' and run.status in ('done', 'delivered') and run.created_at > p_now - interval '4 days'
      and not exists (select 1 from public.automation_runs x where x.dedupe_key = 'checkin_reminder:' || run.form_id)
  loop
    begin
    select * into v_eff from private.automation_effective(r.workspace_id, r.client_id, 'checkin_reminder');
    if not v_eff.enabled or r.created_at + make_interval(hours => (v_eff.params ->> 'delay_hours')::integer) > p_now then
      continue;
    end if;
    v_dedupe := 'checkin_reminder:' || r.form_id;
    v_zone := coalesce(public.client_zone(r.client_id, r.workspace_id), 'UTC');
    v_skip := case
      when r.form_status = 'submitted' then 'submitted'
      when not exists (select 1 from public.workspace_members m
                       where m.workspace_id = r.workspace_id and m.user_id = r.client_id and m.role = 'client')
        then 'not_client'
      when private.is_paused(r.workspace_id, r.client_id) then 'paused'
    end;
    if v_skip = 'submitted' then
      insert into public.automation_runs (workspace_id, client_id, key, dedupe_key, status, reason, form_id, created_at,
        updated_at)
      values (r.workspace_id, r.client_id, 'checkin_reminder', v_dedupe, 'cancelled', 'submitted', r.form_id, p_now, p_now)
      on conflict on constraint automation_runs_dedupe do nothing;
      continue;
    elsif v_skip is not null then
      perform private.automation_record(r.workspace_id, r.client_id, 'checkin_reminder', v_dedupe, v_zone, p_now, false,
        null, null, null, r.form_id, p_skip => v_skip);
      continue;
    end if;
    if private.automation_push_block(r.client_id, v_zone, p_now) = 'quiet_hours' then
      continue;
    end if;
    v_text := private.automation_text('checkin_reminder') || v_eff.wording;
    perform private.automation_record(r.workspace_id, r.client_id, 'checkin_reminder', v_dedupe, v_zone, p_now, true,
      'checkin_reminder', v_text,
      jsonb_build_object('actorName', coalesce(private.push_first_name(r.created_by), ''), 'formId', r.form_id,
        'title', v_text ->> 'title', 'body', v_text ->> 'body'), r.form_id);
    v_reminders := v_reminders + 1;
    exception when others then
      v_errors := v_errors + 1;
      perform private.automation_error(r.workspace_id, r.client_id, 'checkin_reminder', p_now, sqlstate);
    end;
  end loop;

  -- A1-3..5 nudges, 9:00-10:00 client time, for current clients with the automation on (client row, else all-clients row).
  for c in
    select m.workspace_id, m.user_id as client_id, m.created_at as joined_at, k.key
    from public.workspace_members m
    cross join unnest(array['missed_session', 'quiet_week', 'rescan']) k(key)
    where m.role = 'client'
      and exists (select 1 from public.automation_settings a
                  where a.workspace_id = m.workspace_id and a.key = k.key and a.enabled
                    and (a.client_id = m.user_id or a.client_id is null))
    order by m.workspace_id, m.user_id, array_position(array['missed_session', 'quiet_week', 'rescan'], k.key)
  loop
    begin
    select * into v_eff from private.automation_effective(c.workspace_id, c.client_id, c.key);
    if not v_eff.enabled then
      continue;
    end if;
    v_zone := coalesce(public.client_zone(c.client_id, c.workspace_id), 'UTC');
    v_local := p_now at time zone v_zone;
    if v_local::time < time '09:00' or v_local::time >= time '10:00' then
      continue;
    end if;
    v_dedupe := null;
    v_workout := null;
    v_text := private.automation_text(c.key) || v_eff.wording;

    if c.key = 'missed_session' then
      -- A workout planned for yesterday with no completed log (a moved one is no longer on yesterday).
      select w.id, w.name into v_workout, v_name
      from public.workouts w
      where w.workspace_id = c.workspace_id and w.client_id = c.client_id and w.scheduled_on = v_local::date - 1
        and not exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status = 'completed')
      order by w.created_at, w.id limit 1;
      if v_workout is not null then
        v_dedupe := 'missed_session:' || c.workspace_id || ':' || c.client_id || ':' || (v_local::date - 1);
        -- Cut to the saved-text limit once the name is in (a text may hold {workout} more than once).
        v_text := jsonb_set(v_text, '{body}', to_jsonb(left(replace(v_text ->> 'body', '{workout}', v_name), 280)));
      end if;
    elsif c.key = 'quiet_week' then
      v_last := greatest(
        (select max(l.finished_at) from public.workout_logs l
         where l.workspace_id = c.workspace_id and l.client_id = c.client_id and l.status = 'completed'),
        (select max(ml.eaten_at) from public.meals ml where ml.workspace_id = c.workspace_id and ml.client_id = c.client_id),
        c.joined_at);
      if v_last <= p_now - make_interval(days => (v_eff.params ->> 'days')::integer) then
        v_dedupe := 'quiet_week:' || c.workspace_id || ':' || c.client_id || ':' || (v_last at time zone v_zone)::date;
      end if;
    elsif c.key = 'rescan' then
      select max(b.measured_on) into v_scan from public.body_measurements b
      where b.workspace_id = c.workspace_id and b.client_id = c.client_id;
      if v_scan is not null and v_local::date - v_scan >= 7 * (v_eff.params ->> 'weeks')::integer then
        v_dedupe := 'rescan:' || c.workspace_id || ':' || c.client_id || ':' || v_scan;
      end if;
    end if;
    if v_dedupe is null then
      continue;
    end if;

    v_skip := case when private.is_paused(c.workspace_id, c.client_id) then 'paused' end;
    if v_skip is not null then
      perform private.automation_record(c.workspace_id, c.client_id, c.key, v_dedupe, v_zone, p_now, false, null, null,
        null, null, v_workout, v_skip);
      continue;
    end if;
    if private.automation_record(c.workspace_id, c.client_id, c.key, v_dedupe, v_zone, p_now,
         coalesce((v_eff.params ->> 'push')::boolean, false), 'nudge', v_text,
         jsonb_build_object('key', c.key, 'title', v_text ->> 'title', 'body', v_text ->> 'body', 'workoutId', v_workout),
         null, v_workout) is not null then
      v_nudges := v_nudges + 1;
    end if;
    exception when others then
      v_errors := v_errors + 1;
      perform private.automation_error(c.workspace_id, c.client_id, c.key, p_now, sqlstate);
    end;
  end loop;

  return jsonb_build_object('checkins', v_checkins, 'reminders', v_reminders, 'nudges', v_nudges, 'errors', v_errors);
end;
$$;
