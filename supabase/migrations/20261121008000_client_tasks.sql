-- Coach-assigned tasks (boards TK1–TK4): "Send me a photo of your fridge", "Walk 8,000 steps daily". The coach
-- creates, edits and deletes them (one task can go to several clients at once: each gets their own row); the client
-- reads their own and ticks them done or undoes the tick. Due / overdue / occurrence rules live in
-- packages/shared/src/tasks/tasks.ts; this file mirrors them where the database needs them (the 9 am reminder).
--
-- Tables
--   client_tasks             one row per client per task. A repeating task (daily / weekly) needs due_on: its
--                            first occurrence; later ones fall every day or every 7 days after it. Deleting is a hard
--                            delete (a task the coach deletes is simply gone for both sides; completions go with it).
--   client_task_completions  one row per tick. A one-off task has at most one (occurred_on null); a repeating task
--                            has at most one per occurrence (occurred_on = that occurrence's date). This one table is
--                            the only record of "done" for both kinds, so there is no completed_at on client_tasks
--                            that could disagree with it: done = a completion exists (for the current occurrence).
--
-- Access (plain RLS with is_coach_of / is_client_in). The only security definer function is the undo trigger in
-- section 2, which only moves a task's updated_at so the coach's open page hears of the undo.
--   coach of the workspace  reads everything (a removed client's tasks too); creates, edits, deletes tasks and marks
--                           them done / undone only for a current client.
--   the client              reads their own tasks while they are a current client; adds a completion to their own
--                           task (column grants: only task_id and occurred_on) and deletes their own completion (undo).
--                           They can never edit or delete a task.
--   everyone else           nothing (other workspaces, other clients, anon).
--
-- Notifications
--   coach  in-app: a completion (or its undo) shows on the client's Overview (Tasks card, Updates) at once through
--          Realtime. Coaches
--          use the website, which has no push channel (push devices are the client iPhone app's).
--   client one push at 9 am local on a due day ("You have a task from Luca due today"; never the task text), queued
--          by a pg_cron job into the existing push outbox and sent by the existing send-push function.

-- 1. Tasks ------------------------------------------------------------------------------------------------------------

create table public.client_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  title text not null check (char_length(title) between 1 and 200 and title = btrim(title)),
  note text not null default '' check (char_length(note) <= 1000),
  due_on date check (due_on between date '2000-01-01' and date '2100-12-31'),
  repeat text not null default 'none' check (repeat in ('none', 'daily', 'weekly')),
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint client_tasks_repeat_needs_start check (repeat = 'none' or due_on is not null)
);
create index client_tasks_client_idx on public.client_tasks (workspace_id, client_id, created_at);
create index client_tasks_client_id_idx on public.client_tasks (client_id);
create index client_tasks_created_by_idx on public.client_tasks (created_by);

create trigger client_tasks_touch before update on public.client_tasks
  for each row execute function public.touch_updated_at();

revoke all on table public.client_tasks from anon, authenticated, service_role;
grant select, delete on public.client_tasks to authenticated;
-- created_by is not insertable (it defaults to the caller); workspace and client never change.
grant insert (workspace_id, client_id, title, note, due_on, repeat) on public.client_tasks to authenticated;
grant update (title, note, due_on, repeat) on public.client_tasks to authenticated;
grant select, insert, update, delete on public.client_tasks to service_role;

alter table public.client_tasks enable row level security;

create policy client_tasks_select on public.client_tasks for select to authenticated
  using (public.is_coach_of(workspace_id)
    or (client_id = (select auth.uid()) and public.is_client_in(workspace_id, client_id)));
create policy client_tasks_insert on public.client_tasks for insert to authenticated
  with check (public.is_coach_of(workspace_id) and public.is_client_in(workspace_id, client_id));
create policy client_tasks_update on public.client_tasks for update to authenticated
  using (public.is_coach_of(workspace_id) and public.is_client_in(workspace_id, client_id))
  with check (public.is_coach_of(workspace_id) and public.is_client_in(workspace_id, client_id));
create policy client_tasks_delete on public.client_tasks for delete to authenticated
  using (public.is_coach_of(workspace_id) and public.is_client_in(workspace_id, client_id));

-- 2. Completions ------------------------------------------------------------------------------------------------------

create table public.client_task_completions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.client_tasks on delete cascade,
  -- Copied from the task by the trigger below (never from the caller), so the policies can check them.
  workspace_id uuid not null references public.workspaces on delete cascade,
  client_id uuid not null references auth.users on delete cascade,
  occurred_on date,
  completed_by uuid references auth.users on delete set null,
  completed_at timestamptz not null default now(),
  -- One per one-off task (null), one per occurrence of a repeating task.
  constraint client_task_completions_once unique nulls not distinct (task_id, occurred_on)
);
create index client_task_completions_client_idx on public.client_task_completions (workspace_id, client_id, completed_at desc);
create index client_task_completions_client_id_idx on public.client_task_completions (client_id);
create index client_task_completions_completed_by_idx on public.client_task_completions (completed_by);

-- Fills in the owner columns from the task and checks the occurrence. Security invoker: the task is read with the
-- caller's own RLS, so a task they cannot see does not exist for them (42501). Who did it and when are set here, so
-- they can't be spoofed.
--   one-off      occurred_on must be null;
--   repeating    occurred_on must be one of its occurrences (on or after due_on, every day / every 7 days), and not
--                after tomorrow (the server can't know the client's zone; tomorrow covers every zone's today).
create function public.client_task_completion_fill() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_task public.client_tasks%rowtype;
begin
  select * into v_task from public.client_tasks t where t.id = new.task_id;
  if v_task.id is null then
    raise exception 'task not found' using errcode = '42501';
  end if;
  new.workspace_id := v_task.workspace_id;
  new.client_id := v_task.client_id;
  new.completed_by := auth.uid();
  new.completed_at := now();
  if v_task.repeat = 'none' then
    if new.occurred_on is not null then
      raise exception 'a one-off task has no occurrence date' using errcode = '22023';
    end if;
  else
    if new.occurred_on is null or new.occurred_on < v_task.due_on or new.occurred_on > current_date + 1
       or (v_task.repeat = 'weekly' and (new.occurred_on - v_task.due_on) % 7 <> 0) then
      raise exception 'not an occurrence of this task' using errcode = '22023';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.client_task_completion_fill() from public, anon, authenticated;
create trigger client_task_completions_fill before insert on public.client_task_completions
  for each row execute function public.client_task_completion_fill();

revoke all on table public.client_task_completions from anon, authenticated, service_role;
grant select, delete on public.client_task_completions to authenticated;
grant insert (task_id, occurred_on) on public.client_task_completions to authenticated;
grant select, insert, update, delete on public.client_task_completions to service_role;

alter table public.client_task_completions enable row level security;

-- is_client_in(ws, client) is true for the client themself or a coach of ws, and only while they are a current client.
create policy client_task_completions_select on public.client_task_completions for select to authenticated
  using (public.is_coach_of(workspace_id)
    or (client_id = (select auth.uid()) and public.is_client_in(workspace_id, client_id)));
create policy client_task_completions_insert on public.client_task_completions for insert to authenticated
  with check (public.is_client_in(workspace_id, client_id));
create policy client_task_completions_delete on public.client_task_completions for delete to authenticated
  using (public.is_client_in(workspace_id, client_id));

-- An undo deletes a completion, and Realtime can't filter or check DELETE events, so the coach's open Overview would
-- never hear of it. Instead the undo moves the task's updated_at, which arrives as a filtered, RLS-checked UPDATE on
-- client_tasks. Security definer because the client may not update tasks; it is a trigger only (no one can call it)
-- and writes nothing but the time on the one task the deleted completion belonged to.
create function private.client_task_completion_undone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.client_tasks t set updated_at = now() where t.id = old.task_id;
  return null;
end;
$$;
revoke execute on function private.client_task_completion_undone() from public, anon, authenticated, service_role;
create trigger client_task_completions_undone after delete on public.client_task_completions
  for each row execute function private.client_task_completion_undone();

-- 3. Realtime: the coach's Overview updates as soon as the client ticks a task (or undoes it). ---------------------

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['client_tasks', 'client_task_completions'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end;
$$;

-- 4. The 9 am due-day push -------------------------------------------------------------------------------------------

-- A new push type, switchable like the others (packages/shared/src/push/catalogue.ts lists the same keys).
alter table public.push_outbox drop constraint push_outbox_type_check;
alter table public.push_outbox add constraint push_outbox_type_check check (type in (
  'workout_assigned', 'workout_changed', 'daily_reminder', 'coach_logged', 'message', 'workout_comment',
  'meal_comment', 'food_targets', 'community_coach_post', 'community_activity', 'test', 'task_due'
));
alter table public.notification_prefs drop constraint notification_prefs_disabled_check;
alter table public.notification_prefs add constraint notification_prefs_disabled_check check (disabled <@ array[
  'workout_assigned', 'workout_changed', 'daily_reminder', 'coach_logged', 'still_training', 'message',
  'workout_comment', 'meal_comment', 'food_targets', 'community_coach_post', 'community_activity', 'task_due'
]::text[]);
-- One task reminder per client, workspace and local day (the workspace is in the group key).
create unique index push_outbox_task_due_key on public.push_outbox (user_id, group_key) where type = 'task_due';

-- Queues the due-day reminder for every current client whose local time is between 9:00 and 10:00 and who has at
-- least one task due that day and not done (a one-off due that day; a repeating task with an occurrence that day).
-- One push per client, workspace and local day, so a client with tasks from two coaches hears from both. It names the
-- coach who set the earliest of them and how many there are; never the task text.
-- Skipped: clients with no known zone (as for the daily workout reminder) and clients with no iPhone on build 10 or
-- later (tasks first ship in build 10). The sender also sends a task push only to the devices on build 10 or later
-- (push_user_context returns each token's build), so an older phone of the same client never gets one.
-- Cheap first: only clients with an open task that could be due today anywhere (UTC ±1 day for one-offs, any started
-- repeating task) get their zone worked out.
-- Runs from pg_cron as the migration owner; no one signed in may call it (plain invoker function, not definer).
-- p_now is only for tests.
create function private.enqueue_task_reminders(p_now timestamptz default now()) returns integer
language sql set search_path = '' as $$
  with candidates as (
    select distinct t.client_id as user_id, t.workspace_id
    from public.client_tasks t
    join public.workspace_members m on m.workspace_id = t.workspace_id and m.user_id = t.client_id and m.role = 'client'
    where (
        (t.repeat = 'none'
          and t.due_on between (p_now at time zone 'UTC')::date - 1 and (p_now at time zone 'UTC')::date + 1
          and not exists (select 1 from public.client_task_completions x where x.task_id = t.id))
        or (t.repeat in ('daily', 'weekly') and t.due_on <= (p_now at time zone 'UTC')::date + 1)
      )
      and exists (select 1 from public.push_devices d where d.user_id = t.client_id and d.app_build >= 10)
  ), local as (
    select c.user_id, c.workspace_id, (p_now at time zone z.zone) as at
    from candidates c
    cross join lateral (select public.client_zone(c.user_id, c.workspace_id) as zone) z
    where z.zone is not null
  ), due as (
    select l.user_id, l.workspace_id, l.at::date as day, t.created_by, t.created_at, t.id
    from local l
    join public.client_tasks t on t.client_id = l.user_id and t.workspace_id = l.workspace_id
    where l.at::time >= time '09:00' and l.at::time < time '10:00'
      and (
        (t.repeat = 'none' and t.due_on = l.at::date
          and not exists (select 1 from public.client_task_completions x where x.task_id = t.id))
        or (t.repeat in ('daily', 'weekly') and t.due_on <= l.at::date
          and (t.repeat = 'daily' or (l.at::date - t.due_on) % 7 = 0)
          and not exists (select 1 from public.client_task_completions x
                          where x.task_id = t.id and x.occurred_on = l.at::date))
      )
  ), grouped as (
    select d.user_id, d.workspace_id, d.day, count(*)::integer as n,
      (array_agg(d.created_by order by d.created_at, d.id))[1] as coach
    from due d
    group by d.user_id, d.workspace_id, d.day
  ), queued as (
    insert into public.push_outbox (user_id, workspace_id, type, group_key, data, not_before)
    select g.user_id, g.workspace_id, 'task_due', 'task_due:' || g.workspace_id || ':' || g.day,
      jsonb_build_object('actorName', coalesce(private.push_first_name(g.coach), ''), 'count', g.n), p_now
    from grouped g
    on conflict (user_id, group_key) where type = 'task_due' do nothing
    returning 1
  )
  select count(*)::integer from queued;
$$;
revoke execute on function private.enqueue_task_reminders(timestamptz) from public, anon, authenticated, service_role;

-- Every 15 minutes, like the daily workout reminder; the unique index keeps it to one push a day.
select cron.unschedule(jobid) from cron.job where jobname = 'push-task-reminders';
select cron.schedule('push-task-reminders', '*/15 * * * *', 'select private.enqueue_task_reminders()');

-- The sender's per-user context gains each device token's build (same order as tokens; null when the phone never sent
-- one), so a push type that needs a newer app (task_due: build 10) goes only to the devices that have it. Otherwise as
-- in 20261109000300_push_sender.sql.
drop function public.push_user_context(uuid[]);
create function public.push_user_context(p_user_ids uuid[])
returns table (user_id uuid, prefs jsonb, time_zone text, badge integer, tokens text[], builds integer[])
language sql stable security definer set search_path = '' as $$
  select u.id,
    (select to_jsonb(np) - 'user_id' - 'updated_at' from public.notification_prefs np where np.user_id = u.id),
    coalesce((
      select public.client_zone(u.id, m.workspace_id) from public.workspace_members m
      where m.user_id = u.id and m.role = 'client'
      order by m.created_at, m.workspace_id
      limit 1
    ), 'UTC'),
    public.push_badge_count(u.id),
    coalesce((select array_agg(d.token order by d.updated_at desc, d.token) from public.push_devices d where d.user_id = u.id),
      '{}'::text[]),
    coalesce((select array_agg(d.app_build order by d.updated_at desc, d.token) from public.push_devices d where d.user_id = u.id),
      '{}'::integer[])
  from (select distinct x as id from unnest(p_user_ids) x where x is not null) u;
$$;
revoke execute on function public.push_user_context(uuid[]) from public, anon, authenticated;
grant execute on function public.push_user_context(uuid[]) to service_role;
