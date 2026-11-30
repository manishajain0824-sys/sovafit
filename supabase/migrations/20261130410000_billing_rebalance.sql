-- Coach billing, step 4, part 2: keep the active/paused split right on every limit change (spec 6; step4 must-do 1, 3-7,
-- M1). All of it is inactive while app_config.billing_enforced = false (billing_rebalance returns at once), except
-- trial_ends_at, which is set when a billing switch is first turned on (must-do 6).
--
-- 1. public.billing_rebalance(ws): the service-role wrapper Step 3's billing_apply calls after a change (must-do 4).
-- 2. workspace_billing AFTER UPDATE of a limit input (status, tier, interval, price book, market, override, trial end,
--    paid period end) rebalances that workspace, whoever wrote the row: upgrade, downgrade, lapse, comp, override,
--    trial changes (must-do 4).
-- 3. client_invites AFTER DELETE of an open invite rebalances: a cancelled invite frees a seat (must-do 7).
-- 4. private.billing_rebalance_all(), hourly by pg_cron: what changes with time alone (a trial or paid period ending,
--    an invite expiring) (must-do 4, 7).
-- 5. app_config AFTER UPDATE: when billing_enabled or billing_enforced is first turned on, trialing workspaces with no
--    trial end get now() + 30 days (null would mean 15 clients forever, must-do 6); when billing_enforced is turned
--    on, every workspace is rebalanced once (must-do 5). Workspaces created while billing is on start a 30-day trial.
-- 6. choose_active_clients: at most limit - open invites while enforced (must-do 3: otherwise seats exceed the limit,
--    the invitee joins paused and that resets the 30-day wait). It now takes the billing row lock before the workspace
--    lock, the same order as (2), so the two can't deadlock.
-- 7. live_sync_program skips a paused client's assignments while enforced (must-do 1): a coach's library or program
--    edit must not fail because one of the assigned clients is paused.
-- 8. public.my_billing(ws): what a coach of the workspace may see about its billing (M1), for the coach website.
--
-- Lock order, everywhere: invite row -> billing row -> per-user lock -> workspace advisory lock (taken last).

set local lock_timeout = '5s';

create schema if not exists private;

-- 0. As 20261130000500, except that an unlimited workspace (comped) un-pauses everyone: becoming comped is an upgrade.
create or replace function private.billing_rebalance(p_ws uuid, p_joined uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_limit integer;
  v_active integer;
  v_free integer;
begin
  if not private.billing_enforced() then
    return;
  end if;
  -- Gone (e.g. members cascading from a workspace delete): nothing to keep in balance.
  if not exists (select 1 from public.workspaces w where w.id = p_ws) then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('billing_ws:' || p_ws::text, 0));

  v_limit := private.client_limit(p_ws);
  if v_limit is null then
    -- Unlimited (comped): nobody is paused.
    delete from public.paused_clients p where p.workspace_id = p_ws;
    return;
  end if;

  select count(*)::integer into v_active
  from public.workspace_members m
  where m.workspace_id = p_ws and m.role = 'client'
    and not exists (select 1 from public.paused_clients p where p.workspace_id = m.workspace_id and p.user_id = m.user_id);

  if v_active > v_limit then
    insert into public.paused_clients (workspace_id, user_id)
    select m.workspace_id, m.user_id
    from public.workspace_members m
    where m.workspace_id = p_ws and m.role = 'client'
      and not exists (select 1 from public.paused_clients p where p.workspace_id = m.workspace_id and p.user_id = m.user_id)
    order by (m.user_id = p_joined) desc nulls last,
             (select max(l.last_activity_at) from public.workout_logs l
              where l.workspace_id = m.workspace_id and l.client_id = m.user_id) asc nulls first,
             m.created_at desc nulls last, m.user_id desc
    limit v_active - v_limit
    on conflict do nothing;
  elsif p_joined is null then
    v_free := greatest(0, v_limit - private.seats_in_use(p_ws));
    if v_free = 0 then
      return;
    end if;
    delete from public.paused_clients p
    using (
      select m.user_id
      from public.workspace_members m
      join public.paused_clients pc on pc.workspace_id = m.workspace_id and pc.user_id = m.user_id
      where m.workspace_id = p_ws and m.role = 'client'
      order by (select max(l.last_activity_at) from public.workout_logs l
                where l.workspace_id = m.workspace_id and l.client_id = m.user_id) desc nulls last,
               m.created_at desc nulls last, m.user_id
      limit v_free
    ) pick
    where p.workspace_id = p_ws and p.user_id = pick.user_id;
  end if;
end;
$$;

-- 1 ------------------------------------------------------------------------------------------------------------------
create function public.billing_rebalance(p_ws uuid) returns void
language sql security definer set search_path = '' as $$
  select private.billing_rebalance(p_ws);
$$;
revoke execute on function public.billing_rebalance(uuid) from public, anon, authenticated;
grant execute on function public.billing_rebalance(uuid) to service_role;

-- 2 ------------------------------------------------------------------------------------------------------------------
create function private.billing_limit_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.billing_rebalance(new.workspace_id);
  return null;
end;
$$;

create trigger workspace_billing_rebalance
  after update of status, tier_code, interval, price_book, market, client_limit_override, trial_ends_at, current_period_end
  on public.workspace_billing
  for each row
  when ((old.status, old.tier_code, old.interval, old.price_book, old.market, old.client_limit_override,
         old.trial_ends_at, old.current_period_end)
        is distinct from
        (new.status, new.tier_code, new.interval, new.price_book, new.market, new.client_limit_override,
         new.trial_ends_at, new.current_period_end))
  execute function private.billing_limit_changed();

-- 3 ------------------------------------------------------------------------------------------------------------------
create function private.billing_invite_gone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.billing_rebalance(old.workspace_id);
  return null;
end;
$$;

create trigger client_invites_billing_rebalance after delete on public.client_invites
  for each row when (old.accepted_at is null) execute function private.billing_invite_gone();

-- 4 ------------------------------------------------------------------------------------------------------------------
-- One workspace at a time, in id order (each takes only its own workspace lock, so two runs never deadlock).
create function private.billing_rebalance_all() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid;
  v_n integer := 0;
begin
  if not private.billing_enforced() then
    return 0;
  end if;
  for v_ws in select w.id from public.workspaces w order by w.id loop
    perform private.billing_rebalance(v_ws);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

select cron.schedule('billing-rebalance', '23 * * * *', 'select private.billing_rebalance_all()');

-- 5 ------------------------------------------------------------------------------------------------------------------
create function private.billing_switches_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.billing_enabled and not old.billing_enabled) or (new.billing_enforced and not old.billing_enforced) then
    update public.workspace_billing b set trial_ends_at = now() + interval '30 days'
    where b.status = 'trialing' and b.trial_ends_at is null;
  end if;
  if new.billing_enforced and not old.billing_enforced then
    perform private.billing_rebalance_all();
  end if;
  return null;
end;
$$;

create trigger app_config_billing_switches after update of billing_enabled, billing_enforced on public.app_config
  for each row execute function private.billing_switches_changed();

create or replace function private.create_billing_row() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.workspace_billing (workspace_id, market, status, tier_code, price_book, trial_ends_at)
  values (new.id, 'usd', 'trialing', 'free', 1,
    -- Billing on: the 30-day trial starts now. Off: it starts when billing is switched on (billing_switches_changed).
    case when coalesce((select c.billing_enabled or c.billing_enforced from public.app_config c limit 1), false)
         then now() + interval '30 days' end)
  on conflict (workspace_id) do nothing;
  return new;
end;
$$;

-- 6 ------------------------------------------------------------------------------------------------------------------
-- As 20261130000500, plus: while enforced, at most limit - open invites (open invites already hold a seat); the
-- billing row is locked before the workspace lock. Staff can choose as well as the owner (M3: owner to confirm).
create or replace function public.choose_active_clients(p_ws uuid, p_active uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_limit integer;
  v_open integer;
  v_choice_at timestamptz;
  v_has_row boolean;
begin
  if p_ws is null or not public.is_coach_of(p_ws) then
    raise exception 'not a coach of this workspace' using errcode = '42501';
  end if;
  if p_active is null then
    raise exception 'a list of client ids is required' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x), '{}'::uuid[]) into v_ids from unnest(p_active) x where x is not null;

  -- Lock order: billing row, then the workspace lock.
  select b.active_choice_at, true into v_choice_at, v_has_row
  from public.workspace_billing b where b.workspace_id = p_ws for update;

  -- Validate under the workspace lock, so membership can't change between the check and the pausing.
  perform pg_advisory_xact_lock(hashtextextended('billing_ws:' || p_ws::text, 0));

  if cardinality(v_ids) <> (select count(*) from public.workspace_members m
                            where m.workspace_id = p_ws and m.role = 'client' and m.user_id = any (v_ids)) then
    raise exception 'every id must be a client of this workspace' using errcode = '22023';
  end if;

  v_limit := private.client_limit(p_ws);
  if v_limit is not null and cardinality(v_ids) > v_limit then
    raise exception 'client_limit' using errcode = 'PT429',
      detail = format('This workspace can have at most %s active clients.', v_limit);
  end if;
  if not private.billing_enforced() or v_limit is null then
    return;
  end if;

  select count(*)::integer into v_open from public.client_invites i
  where i.workspace_id = p_ws and i.accepted_at is null and i.expires_at > now();
  if cardinality(v_ids) > greatest(0, v_limit - v_open) then
    raise exception 'client_limit' using errcode = 'PT429',
      detail = format('This workspace can have at most %s active clients and open invites; %s invites are open. '
                      'Cancel an invite or choose fewer clients.', v_limit, v_open);
  end if;

  if v_has_row is null then
    raise exception 'workspace has no billing row' using errcode = 'P0002';
  end if;
  if v_choice_at is not null and now() - v_choice_at < interval '30 days'
     and not exists (select 1 from public.paused_clients p where p.workspace_id = p_ws and p.paused_at > v_choice_at) then
    raise exception 'active_choice_wait' using errcode = 'PT429',
      detail = format('The active clients can be changed again after %s.', v_choice_at + interval '30 days');
  end if;

  update public.workspace_billing b set active_choice_at = now(), updated_at = now() where b.workspace_id = p_ws;

  delete from public.paused_clients p where p.workspace_id = p_ws and p.user_id = any (v_ids);
  insert into public.paused_clients (workspace_id, user_id)
  select m.workspace_id, m.user_id from public.workspace_members m
  where m.workspace_id = p_ws and m.role = 'client' and m.user_id <> all (v_ids)
  on conflict do nothing;
end;
$$;

-- 7 ------------------------------------------------------------------------------------------------------------------
-- As 20261106011000, plus "and private.coach_can_write_for(a.workspace_id, a.client_id)" on the assignments.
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
        exists (
          select 1 from public.live_sync_tombstones t
          where t.assignment_id = v_assignment.id and t.planned_on = j.day and t.source_workout_id = j.want_source
        ) as tombstoned
      from joined j
      order by j.day, j.copy_id
    loop
      if v_row.copy_id is null then
        -- A program day to fill: not when the coach deleted it, or the client already worked out that day.
        if not v_row.tombstoned and not v_row.day_has_dropped_log then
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

-- 8 ------------------------------------------------------------------------------------------------------------------
-- For a coach of the workspace (42501 otherwise). limit null = unlimited. next_choice_at: when the active clients may
-- be changed again (null = now). choice_free: the next change has no 30-day wait (the first choice, or the first after
-- going over the limit again). No payment details (Razorpay ids, emails) are returned.
create function public.my_billing(p_ws uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  b public.workspace_billing%rowtype;
  v_limit integer;
  v_active integer;
  v_paused integer;
  v_open integer;
  v_free boolean;
begin
  if p_ws is null or not public.is_coach_of(p_ws) then
    raise exception 'not a coach of this workspace' using errcode = '42501';
  end if;
  select * into b from public.workspace_billing wb where wb.workspace_id = p_ws;
  v_limit := private.client_limit(p_ws);
  select count(*) filter (where p.user_id is null)::integer, count(p.user_id)::integer into v_active, v_paused
  from public.workspace_members m
  left join public.paused_clients p on p.workspace_id = m.workspace_id and p.user_id = m.user_id
  where m.workspace_id = p_ws and m.role = 'client';
  select count(*)::integer into v_open from public.client_invites i
  where i.workspace_id = p_ws and i.accepted_at is null and i.expires_at > now();
  v_free := b.active_choice_at is null or now() - b.active_choice_at >= interval '30 days'
    or exists (select 1 from public.paused_clients p where p.workspace_id = p_ws and p.paused_at > b.active_choice_at);
  return jsonb_build_object(
    'enforced', private.billing_enforced(),
    -- Paused clients are locked out of the app (and can't be messaged) only once this is on (20261130400000).
    'clients_locked_out', private.client_lock_on(),
    'status', b.status,
    'tier', b.tier_code,
    'interval', b.interval,
    'limit', v_limit,
    'active', v_active,
    'paused', v_paused,
    'open_invites', v_open,
    'seats_in_use', v_active + v_open,
    'trial_ends_at', b.trial_ends_at,
    'current_period_end', b.current_period_end,
    'cancel_at_period_end', coalesce(b.cancel_at_period_end, false),
    'active_choice_at', b.active_choice_at,
    'choice_free', v_free,
    'next_choice_at', case when v_free then null else b.active_choice_at + interval '30 days' end);
end;
$$;

revoke execute on function private.billing_limit_changed(), private.billing_invite_gone(), private.billing_rebalance_all(),
  private.billing_switches_changed(), private.create_billing_row() from public, anon, authenticated, service_role;
revoke execute on function public.my_billing(uuid) from public, anon;
grant execute on function public.my_billing(uuid) to authenticated;
