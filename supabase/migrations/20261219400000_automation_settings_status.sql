-- Automations P3: a status for each setting (draft / active / paused), a name, the insight it came from, delivery flags,
-- the two new keys (meal_slot_reminder, workout_day_reminder: settings only, the tick sends them in P4) and a counts-only
-- audience preview. Deploy: migration before the web change. Ships alone (security review).
--   status           'active' | 'paused' | 'draft'. `enabled` stays the live switch the tick and automation_effective read; a
--                    trigger keeps the two consistent (a draft or paused row is never enabled), so old code paths keep working.
--                    Back-fill: enabled -> active, off -> paused.
--   name             coach-only label, <= 80 characters.
--   source_insight_id the insight this automation was created from; FK (on delete set null); the RPC only accepts an insight of
--                    the same workspace AND the same client (no cross-tenant link).
--   deliver_card / deliver_push  which channels a send uses (P4 reads them; default both on).
-- Assumption: still one row per (workspace, client, key): several instances of one key are not part of this slice.
-- RLS and grants on automation_settings are unchanged (coach SELECT only; writes only through definer RPCs).

-- 1. Columns, back-fill, trigger ------------------------------------------------------------------------------------------

alter table public.automation_settings
  add column status text not null default 'active' constraint automation_settings_status_check
    check (status in ('draft', 'active', 'paused')),
  add column name text constraint automation_settings_name_check check (char_length(name) <= 80),
  add column source_insight_id uuid references public.client_insights on delete set null,
  add column deliver_card boolean not null default true,
  add column deliver_push boolean not null default true;
update public.automation_settings set status = 'paused' where not enabled;
create index automation_settings_source_insight_idx on public.automation_settings (source_insight_id)
  where source_insight_id is not null;

create function private.automation_status_sync() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    -- The old RPC inserts enabled only (status takes its default 'active'): off means paused.
    if new.status = 'active' and not new.enabled then
      new.status := 'paused';
    end if;
  elsif new.status is not distinct from old.status and new.enabled is distinct from old.enabled then
    -- The old RPC flips enabled only.
    new.status := case when new.enabled then 'active' else 'paused' end;
  end if;
  new.enabled := new.enabled and new.status = 'active';
  return new;
end;
$$;
revoke execute on function private.automation_status_sync() from public, anon, authenticated, service_role;
create trigger automation_settings_status_sync before insert or update on public.automation_settings
  for each row execute function private.automation_status_sync();

-- 2. New keys: extended from whatever the check is now ------------------------------------------------------------------------

do $$
declare
  v_def text;
  v_keys text;
begin
  select substring(pg_get_constraintdef(oid) from '^CHECK (.*)$') into v_def from pg_constraint
  where conrelid = 'public.automation_settings'::regclass and conname = 'automation_settings_key_check';
  if v_def is null then
    raise exception 'automation_settings_key_check not found';
  end if;
  select string_agg(quote_literal(k), ', ') into v_keys from unnest(array['meal_slot_reminder', 'workout_day_reminder']) k;
  execute 'alter table public.automation_settings drop constraint automation_settings_key_check';
  execute format('alter table public.automation_settings add constraint automation_settings_key_check '
    || 'check (%s or key in (%s))', v_def, v_keys);
end;
$$;

-- Superset of the I1 version: every existing key unchanged; slot 1..4 = breakfast, lunch, dinner, snack; send_minute =
-- minutes after local midnight (06:00 to 21:00); weekday ISO 1 Monday .. 7 Sunday (none = every day).
create or replace function private.automation_defaults(p_key text) returns jsonb
language sql immutable set search_path = '' as $$
  select case p_key
    when 'checkin_reminder' then '{"delay_hours": 24}'::jsonb
    when 'missed_session' then '{"push": false}'::jsonb
    when 'quiet_week' then '{"days": 5, "push": false}'::jsonb
    when 'rescan' then '{"weeks": 4, "push": false}'::jsonb
    when 'weekday_misses' then '{"misses": 4, "window": 5}'::jsonb
    when 'harder_same_load' then '{"steps": 2, "sessions": 2}'::jsonb
    when 'lower_output_intake' then '{"output_pct": 80, "intake_pct": 85, "logged_days": 4}'::jsonb
    when 'protein_under' then '{"pct": 80, "days": 4, "client_card": false}'::jsonb
    when 'logging_dropped' then '{}'::jsonb
    when 'weight_vs_plan' then '{"share_pct": 25}'::jsonb
    when 'sleep_shift' then '{"hours": 1}'::jsonb
    when 'new_scan' then '{}'::jsonb
    when 'training_rest_suggestion' then '{"per_week": 3}'::jsonb
    when 'checkin_draft' then '{}'::jsonb
    when 'training_day' then '{}'::jsonb
    when 'extra_workout_day' then '{"push": false}'::jsonb
    when 'high_day_moved' then '{"push": false}'::jsonb
    when 'high_day_missed' then '{"push": false}'::jsonb
    when 'meal_slot_reminder' then '{"slot": 1, "send_minute": 540}'::jsonb
    when 'workout_day_reminder' then '{"send_minute": 540}'::jsonb
  end;
$$;
revoke execute on function private.automation_defaults(text) from public, anon, authenticated, service_role;

create or replace function private.automation_check_params(p_key text, p_params jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare
  v_specs constant jsonb := '{
    "checkin_reminder": {"delay_hours": [12, 72]},
    "missed_session": {"push": "bool"},
    "quiet_week": {"days": [3, 14], "push": "bool"},
    "rescan": {"weeks": [2, 12], "push": "bool"},
    "weekday_misses": {"misses": [3, 5], "window": [4, 6]},
    "harder_same_load": {"steps": [1, 3], "sessions": [2, 3]},
    "lower_output_intake": {"output_pct": [50, 95], "intake_pct": [50, 95], "logged_days": [3, 7]},
    "protein_under": {"pct": [50, 95], "days": [3, 7], "client_card": "bool"},
    "logging_dropped": {},
    "weight_vs_plan": {"share_pct": [10, 50]},
    "sleep_shift": {"hours": [1, 3]},
    "new_scan": {},
    "training_rest_suggestion": {"per_week": [2, 5]},
    "checkin_draft": {},
    "training_day": {},
    "extra_workout_day": {"push": "bool"},
    "high_day_moved": {"push": "bool"},
    "high_day_missed": {"push": "bool"},
    "meal_slot_reminder": {"weekday": [1, 7], "slot": [1, 4], "send_minute": [360, 1260]},
    "workout_day_reminder": {"send_minute": [360, 1260]}
  }';
  v_spec jsonb := v_specs -> p_key;
  v_k text;
  v_v jsonb;
begin
  if v_spec is null then
    raise exception 'Unknown automation.' using errcode = '22023', hint = 'bad_key';
  end if;
  if p_params is null or jsonb_typeof(p_params) <> 'object' or pg_column_size(p_params) > 1024 then
    raise exception 'The settings are not valid.' using errcode = '22023', hint = 'bad_params';
  end if;
  for v_k, v_v in select * from jsonb_each(p_params) loop
    if not v_spec ? v_k then
      raise exception 'Unknown setting %.', v_k using errcode = '22023', hint = 'bad_param';
    end if;
    if v_spec -> v_k = '"bool"'::jsonb then
      if jsonb_typeof(v_v) <> 'boolean' then
        raise exception 'Setting % must be on or off.', v_k using errcode = '22023', hint = 'bad_param';
      end if;
    elsif jsonb_typeof(v_v) <> 'number' or (v_v #>> '{}')::numeric <> trunc((v_v #>> '{}')::numeric) then
      raise exception 'Setting % must be a whole number.', v_k using errcode = '22023', hint = 'bad_param';
    elsif (v_v #>> '{}')::numeric < (v_spec -> v_k ->> 0)::numeric or (v_v #>> '{}')::numeric > (v_spec -> v_k ->> 1)::numeric then
      raise exception 'Setting % must be between % and %.', v_k, v_spec -> v_k ->> 0, v_spec -> v_k ->> 1
        using errcode = '22023', hint = 'out_of_range';
    end if;
  end loop;
  -- "4 of the last 5": the misses can never be more than the window.
  if p_key = 'weekday_misses'
     and ((private.automation_defaults(p_key) || p_params) ->> 'misses')::integer
         > ((private.automation_defaults(p_key) || p_params) ->> 'window')::integer then
    raise exception 'Misses cannot be more than the sessions looked at.' using errcode = '22023', hint = 'out_of_range';
  end if;
end;
$$;
revoke execute on function private.automation_check_params(text, jsonb) from public, anon, authenticated, service_role;

-- 3. Coach write: one setting with status, name, delivery and (optional) source insight -----------------------------------------
-- Refuses: 42501 not this coach's current client / two-step / unknown caller; PT429 client paused; 22023 bad input
-- (hints bad_key, bad_param, out_of_range, bad_status, bad_name, bad_delivery, bad_insight, bad_wording as the checks give).
-- enabled follows status (only 'active' is live). A draft is never sent.
create function public.save_automation_instance(p_workspace_id uuid, p_client_id uuid, p_key text, p_status text,
  p_name text, p_params jsonb default '{}', p_wording jsonb default '{}', p_deliver_card boolean default true,
  p_deliver_push boolean default true, p_source_insight_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_wording jsonb;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
begin
  if v_uid is null or p_workspace_id is null
     or not public.is_coach_of(p_workspace_id)
     or p_workspace_id = any ((select public.coach_locked_workspaces())::uuid[])
     or (p_client_id is not null and not public.is_client_in(p_workspace_id, p_client_id)) then
    raise exception 'You cannot change automations here.' using errcode = '42501';
  end if;
  if p_client_id is not null and private.is_paused(p_workspace_id, p_client_id) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to change their automations.';
  end if;
  perform private.automation_check_params(p_key, p_params);
  v_wording := private.automation_check_wording(p_wording);
  if p_status is null or p_status not in ('draft', 'active', 'paused') then
    raise exception 'Choose draft, active or paused.' using errcode = '22023', hint = 'bad_status';
  end if;
  if char_length(v_name) > 80 then
    raise exception 'The name is too long.' using errcode = '22023', hint = 'bad_name';
  end if;
  if p_deliver_card is null or p_deliver_push is null or (p_status = 'active' and not p_deliver_card and not p_deliver_push) then
    raise exception 'Choose how it is delivered.' using errcode = '22023', hint = 'bad_delivery';
  end if;
  if p_source_insight_id is not null and (p_client_id is null or not exists (
       select 1 from public.client_insights i
       where i.id = p_source_insight_id and i.workspace_id = p_workspace_id and i.client_id = p_client_id)) then
    raise exception 'That insight is not for this client.' using errcode = '22023', hint = 'bad_insight';
  end if;

  insert into public.automation_settings (workspace_id, client_id, key, enabled, status, name, params, wording,
    deliver_card, deliver_push, source_insight_id, updated_by)
  values (p_workspace_id, p_client_id, p_key, p_status = 'active', p_status, v_name, p_params, v_wording,
    p_deliver_card, p_deliver_push, p_source_insight_id, v_uid)
  on conflict on constraint automation_settings_one do update
    set enabled = excluded.enabled, status = excluded.status, name = excluded.name, params = excluded.params,
        wording = excluded.wording, deliver_card = excluded.deliver_card, deliver_push = excluded.deliver_push,
        source_insight_id = excluded.source_insight_id, updated_by = excluded.updated_by, updated_at = now();
end;
$$;
revoke execute on function public.save_automation_instance(uuid, uuid, text, text, text, jsonb, jsonb, boolean, boolean, uuid)
  from public, anon;
grant execute on function public.save_automation_instance(uuid, uuid, text, text, text, jsonb, jsonb, boolean, boolean, uuid)
  to authenticated;

-- 4. Audience preview: counts only -----------------------------------------------------------------------------------------
-- clients = current clients of the workspace; paused = of those, paused; eligible = clients - paused; switched_off = eligible
-- clients whose own row for this key is not active. No names, ids, reasons or health data.
create function public.automation_audience_preview(p_workspace_id uuid, p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_clients integer;
  v_paused integer;
  v_off integer;
begin
  if (select auth.uid()) is null or p_workspace_id is null
     or not public.is_coach_of(p_workspace_id)
     or p_workspace_id = any ((select public.coach_locked_workspaces())::uuid[]) then
    raise exception 'You cannot see this audience.' using errcode = '42501';
  end if;
  perform private.automation_check_params(p_key, '{}'::jsonb);
  select count(*)::integer, count(*) filter (where pc.user_id is not null)::integer
    into v_clients, v_paused
  from public.workspace_members m
  left join public.paused_clients pc on pc.workspace_id = m.workspace_id and pc.user_id = m.user_id
  where m.workspace_id = p_workspace_id and m.role = 'client';
  select count(*)::integer into v_off
  from public.automation_settings s
  join public.workspace_members m on m.workspace_id = s.workspace_id and m.user_id = s.client_id and m.role = 'client'
  where s.workspace_id = p_workspace_id and s.key = p_key and s.status <> 'active'
    and not exists (select 1 from public.paused_clients pc where pc.workspace_id = s.workspace_id and pc.user_id = s.client_id);
  return jsonb_build_object('clients', v_clients, 'paused', v_paused, 'eligible', v_clients - v_paused, 'switched_off', v_off);
end;
$$;
revoke execute on function public.automation_audience_preview(uuid, text) from public, anon;
grant execute on function public.automation_audience_preview(uuid, text) to authenticated;
