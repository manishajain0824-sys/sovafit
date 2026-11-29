-- Swap today's workout (coach Luis's request; mockup approved 2026-11-29, sovafit-ops/mockups/client-swap).
--
-- A client may swap today's planned workout for one they did before, or build their own as they go, when their coach
-- turns it on for them. The planned workout is never deleted or moved: it stays on its day, and the log done instead
-- says which planned workout it replaced, so the phone shows "Swapped" and the coach sees "Swapped A for B".
--
-- 1. client_settings: one row per client (workspace_id + user_id), allow_workout_swap off by default (no row = off).
--      the client's coach (is_coach_of)  reads, adds and changes it, only for a current client of his workspace.
--      the client                        reads their own row while they are a client (is_client_in).
--      everyone else                     nothing: other clients, other workspaces' coaches, anon. Nobody deletes.
--
-- 2. workout_logs.replaces_workout_id + swap_kind ('past' = a past workout redone, 'own' = built their own).
--    Deliberately no foreign key to workouts: a second one between the two tables would make every embed of one from
--    the other ambiguous in the API, and builds already on phones embed workouts from workout_logs (fetchLogsForDays,
--    `workouts!inner(scheduled_on)`). Like log_exercises.planned_workout_exercise_id it is a hint; readers look the
--    workout up and cope with it being gone.
--
-- 3. The save's optional "swap" key ({ replacesWorkoutId, kind }), read by a wrapper around private.save_workout_log_as
--    (the 20261125100000 version, renamed, unchanged), after the log itself is saved:
--      key absent   keep what is stored. Every older build and the coach website send no key; their saves never
--                   change or lose a swap, and nothing about the old "log a workout not on the plan" path changes.
--      key null     clear it.
--      an object    store it when it names the client's own planned workout in the log's workspace, planned for the
--                   client's today (a day either way, for time zones and a late upload), the log itself is unplanned,
--                   and their coach allows swapping; otherwise store none. Never a refused save: the phone treats a
--                   refusal as final and would drop the workout. The same value as stored is kept as it is, so a
--                   later save (past midnight, or after the coach switched it off) never drops the link.
--
-- Older builds: they never read client_settings or the new columns. Their selects name their columns (a select of
-- workout_logs gets the same keys), realtime rows carry two extra keys they ignore, and their saves work as before.

-- 1. client_settings ---------------------------------------------------------------------------------------------------

create table public.client_settings (
  workspace_id uuid not null references public.workspaces on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  allow_workout_swap boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index client_settings_user_id_idx on public.client_settings (user_id);

create trigger client_settings_touch before update on public.client_settings
  for each row execute function public.touch_updated_at();

revoke all on table public.client_settings from anon, authenticated, service_role;
grant select on public.client_settings to authenticated;
grant insert (workspace_id, user_id, allow_workout_swap) on public.client_settings to authenticated;
grant update (allow_workout_swap) on public.client_settings to authenticated;
grant select, insert, update, delete on public.client_settings to service_role;

alter table public.client_settings enable row level security;

create policy client_settings_select on public.client_settings for select to authenticated
  using (public.is_coach_of(workspace_id)
    or (user_id = (select auth.uid()) and public.is_client_in(workspace_id, user_id)));
create policy client_settings_insert on public.client_settings for insert to authenticated
  with check (public.is_coach_of(workspace_id) and public.is_client_in(workspace_id, user_id));
create policy client_settings_update on public.client_settings for update to authenticated
  using (public.is_coach_of(workspace_id))
  with check (public.is_coach_of(workspace_id) and public.is_client_in(workspace_id, user_id));
-- Coach two-step (20261121010000_coach_db_enforcement.sql), like every other table with a workspace_id.
create policy coach_two_step on public.client_settings as restrictive for all to authenticated
  using (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]))
  with check (workspace_id is null or workspace_id <> all ((select public.coach_locked_workspaces())::uuid[]));

comment on table public.client_settings is
  'Per-client switches the coach sets on the client''s Settings tab (allow_workout_swap: Swap today''s workout).';

-- 2. The swap columns on workout_logs ------------------------------------------------------------------------------------

alter table public.workout_logs
  add column replaces_workout_id uuid,
  add column swap_kind text constraint workout_logs_swap_kind check (swap_kind in ('past', 'own')),
  add constraint workout_logs_swap_both check ((replaces_workout_id is null) = (swap_kind is null)),
  add constraint workout_logs_swap_unplanned check (replaces_workout_id is null or workout_id is null);

create index workout_logs_replaces_idx on public.workout_logs (replaces_workout_id) where replaces_workout_id is not null;

comment on column public.workout_logs.replaces_workout_id is
  'The planned workout (workouts.id, no foreign key on purpose) this unplanned log was done instead of; null otherwise.';
comment on column public.workout_logs.swap_kind is
  '''past'': a past workout done again; ''own'': built their own. Null when not a swap.';

-- 3. The save reads the "swap" key ---------------------------------------------------------------------------------------

-- Applies a doc's "swap" value to a log just saved (see the header). Not callable by anyone but the save below.
create function private.apply_log_swap(p_log_id uuid, p_client uuid, p_swap jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_log public.workout_logs%rowtype;
  v_target uuid;
  v_kind text;
  v_ok boolean := false;
begin
  select * into v_log from public.workout_logs l where l.id = p_log_id and l.client_id = p_client;
  if not found then
    return;
  end if;
  if jsonb_typeof(p_swap) = 'object' and jsonb_typeof(p_swap -> 'replacesWorkoutId') = 'string'
      and public.uuid_text_ok(p_swap ->> 'replacesWorkoutId') and p_swap ->> 'kind' in ('past', 'own') then
    v_target := (p_swap ->> 'replacesWorkoutId')::uuid;
    v_kind := p_swap ->> 'kind';
  end if;
  -- The same swap as stored stays, whatever today is now.
  if v_target is not null and v_target = v_log.replaces_workout_id and v_kind = v_log.swap_kind then
    return;
  end if;
  if v_target is not null and v_log.workout_id is null then
    v_ok := exists (
      select 1 from public.workouts w
      where w.id = v_target and w.client_id = p_client and w.workspace_id = v_log.workspace_id
        and w.scheduled_on between public.client_today(p_client, v_log.workspace_id) - 1
          and public.client_today(p_client, v_log.workspace_id) + 1
    ) and exists (
      select 1 from public.client_settings s
      where s.workspace_id = v_log.workspace_id and s.user_id = p_client and s.allow_workout_swap
    );
  end if;
  update public.workout_logs l
  set replaces_workout_id = case when v_ok then v_target end, swap_kind = case when v_ok then v_kind end
  where l.id = p_log_id
    and (l.replaces_workout_id, l.swap_kind) is distinct from (case when v_ok then v_target end, case when v_ok then v_kind end);
end;
$$;
revoke execute on function private.apply_log_swap(uuid, uuid, jsonb) from public, anon, authenticated, service_role;

-- The tree save itself is unchanged: renamed, and wrapped under its old name, which save_workout_log and
-- coach_save_workout_log call.
alter function private.save_workout_log_as(jsonb, uuid, uuid) rename to save_workout_log_tree_as;
revoke execute on function private.save_workout_log_tree_as(jsonb, uuid, uuid) from public, anon, authenticated, service_role;

create function private.save_workout_log_as(p_doc jsonb, p_client uuid, p_logger uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  v_result := private.save_workout_log_tree_as(p_doc, p_client, p_logger);
  -- Only the client's own save carries a swap (the coach website never sends one, and would not be the one swapping).
  if coalesce((v_result ->> 'applied')::boolean, false) and p_doc ? 'swap' and p_logger = p_client then
    perform private.apply_log_swap((p_doc ->> 'id')::uuid, p_client, p_doc -> 'swap');
  end if;
  return v_result;
end;
$$;
revoke execute on function private.save_workout_log_as(jsonb, uuid, uuid) from public, anon, authenticated, service_role;
