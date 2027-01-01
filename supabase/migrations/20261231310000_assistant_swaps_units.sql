-- The coach assistant (Sova) turns workout swaps on or off by chat, and changes the coach's own units (design spec,
-- section 2 item 20): what its cards read, and the three writes behind the coach's Confirm press. Only adds functions;
-- no table, policy or existing function changes. Deploy order: this migration (after 20261231300000), then
-- assistant-proxy, then the website; the old website never calls any of it.
--
--   assistant_client_swaps        for the card only, never for the model: may this client swap workouts now
--   assistant_swaps_overview      for the card only: clients with swaps off, by name, and how many have them on
--   assistant_my_units            for the card only: the caller's own weight and distance units
--   assistant_set_client_swaps    one client's "Client can swap workouts", on or off
--   assistant_swaps_on_for_all    on for every client who has it off and, when the coach leaves the tick on, for new ones
--   assistant_set_my_units        the caller's own units: no argument names anyone else
--
-- Security definer, because the checks below are private functions. Each one checks who is asking itself: Sova on for
-- this coach's workspace now (two-step sign-in included) and, for one client, a current client of it. Turning swaps off
-- drops that client's planned swaps through the existing trigger on client_settings.
-- A client who turned Sova off is never named and never changed by it, also not by "everyone"; they are only counted.
-- Answers: {"status": "saved"}, also when it is already so (a press sent twice); {"status": "off", "off": [client]}; and
-- {"status": "changed"} when the clients with swaps off, or the coach's units, are not what the card showed (`mark`).
-- The mark is not checked when no client is left with swaps off, or the units are already as asked: nothing the card
-- showed is left to change.
-- The two swap writes first lock the clients' own Sova switch (share mode: reads go on, a client switching it off waits
-- for this short write) and, for everyone, the swap settings; then they check. So an "off" saved before the lock is seen,
-- and one saved after it stays. A lock not had in 3 seconds is an error, with nothing written.

set lock_timeout = '5s';

create function private.assistant_coach_guard(p_workspace uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or p_workspace is null or public.my_assistant_workspace() is distinct from p_workspace
     or not public.is_coach_of(p_workspace)
     or p_workspace = any ((select public.coach_locked_workspaces())::uuid[]) then
    raise exception 'no_access' using errcode = '42501';
  end if;
end;
$$;

-- Every client of the workspace: swaps on (no row is off), and whether Sova may touch them.
create function private.assistant_swap_states(p_workspace uuid)
returns table (client_id uuid, swaps boolean, allowed boolean)
language sql stable security definer set search_path = '' as $$
  select m.user_id, coalesce(s.allow_workout_swap, false), private.assistant_allows(p_workspace, m.user_id)
  from public.workspace_members m
  left join public.client_settings s on s.workspace_id = m.workspace_id and s.user_id = m.user_id
  where m.workspace_id = p_workspace and m.role = 'client';
$$;

create function private.assistant_swaps_mark(p_workspace uuid) returns text
language sql stable security definer set search_path = '' as $$
  select md5(coalesce(string_agg(s.client_id::text, ',' order by s.client_id), ''))
  from private.assistant_swap_states(p_workspace) s where s.allowed and not s.swaps;
$$;

create function public.assistant_client_swaps(p_workspace uuid, p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.assistant_settings_guard(p_workspace, p_client);
  if not public.assistant_client_allowed(p_workspace, p_client) then
    raise exception 'client_not_allowed' using errcode = '42501';
  end if;
  return (select jsonb_build_object('on', s.swaps) from private.assistant_swap_states(p_workspace) s where s.client_id = p_client);
end;
$$;

create function public.assistant_swaps_overview(p_workspace uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.assistant_coach_guard(p_workspace);
  return (select jsonb_build_object(
      'names', coalesce(jsonb_agg(btrim(concat_ws(' ', p.first_name, p.last_name)) order by p.first_name, p.last_name, s.client_id)
        filter (where s.allowed and not s.swaps), '[]'::jsonb),
      'already', count(*) filter (where s.allowed and s.swaps),
      'ai_off', count(*) filter (where not s.allowed and not s.swaps),
      'mark', private.assistant_swaps_mark(p_workspace))
    from private.assistant_swap_states(p_workspace) s
    left join public.profiles p on p.id = s.client_id);
end;
$$;

create function public.assistant_my_units(p_workspace uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.assistant_coach_guard(p_workspace);
  return (select jsonb_build_object('weight', p.units, 'distance', p.distance_unit) from public.profiles p where p.id = (select auth.uid()));
end;
$$;

create function public.assistant_set_client_swaps(p_workspace uuid, p_client uuid, p_on boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' set lock_timeout = '3s' as $$
begin
  perform private.assistant_settings_guard(p_workspace, p_client);
  if p_on is null then
    raise exception 'Say on or off.' using errcode = '22023';
  end if;
  lock table public.client_assistant_choices in share mode;
  if not public.assistant_client_allowed(p_workspace, p_client) then
    return jsonb_build_object('status', 'off', 'off', jsonb_build_array(p_client));
  end if;
  insert into public.client_settings (workspace_id, user_id, allow_workout_swap) values (p_workspace, p_client, p_on)
  on conflict (workspace_id, user_id) do update set allow_workout_swap = excluded.allow_workout_swap
    where public.client_settings.allow_workout_swap is distinct from excluded.allow_workout_swap;
  return '{"status": "saved"}';
end;
$$;

-- On only. Off for everyone stays on the client's Settings page (set_workout_swap_for_all).
create function public.assistant_swaps_on_for_all(p_workspace uuid, p_new_clients boolean, p_mark text) returns jsonb
language plpgsql volatile security definer set search_path = '' set lock_timeout = '3s' as $$
declare
  v_ids uuid[];
begin
  perform private.assistant_coach_guard(p_workspace);
  perform pg_advisory_xact_lock(hashtextextended('assistant_swaps:' || p_workspace::text, 0));
  lock table public.client_assistant_choices in share mode;
  perform 1 from public.client_settings c where c.workspace_id = p_workspace order by c.user_id for update;
  -- Checked and written from one list, so a client who joins in between is not changed unseen.
  select array_agg(s.client_id order by s.client_id) into v_ids
  from private.assistant_swap_states(p_workspace) s where s.allowed and not s.swaps;
  if v_ids is not null then
    if p_mark is distinct from md5(array_to_string(v_ids, ',')) then return '{"status": "changed"}'; end if;
    insert into public.client_settings (workspace_id, user_id, allow_workout_swap)
    select p_workspace, x.id, true from unnest(v_ids) as x(id)
    on conflict (workspace_id, user_id) do update set allow_workout_swap = true;
  end if;
  if coalesce(p_new_clients, false) then
    update public.workspaces w set new_clients_can_swap = true where w.id = p_workspace and not w.new_clients_can_swap;
  end if;
  return '{"status": "saved"}';
end;
$$;

-- A unit left out (null) stays as saved: a distance never picked goes on following weight.
create function public.assistant_set_my_units(p_workspace uuid, p_weight text, p_distance text, p_mark text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_weight text;
  v_distance text;
begin
  perform private.assistant_coach_guard(p_workspace);
  if (p_weight is null and p_distance is null) or p_weight not in ('kg', 'lb') or p_distance not in ('km', 'mi') then
    raise exception 'Pick kg or lb, km or miles.' using errcode = '22023';
  end if;
  select p.units, p.distance_unit into v_weight, v_distance from public.profiles p where p.id = (select auth.uid()) for update;
  if coalesce(p_weight, v_weight) = v_weight and (p_distance is null or p_distance is not distinct from v_distance) then
    return '{"status": "saved"}';
  end if;
  if p_mark is distinct from v_weight || '|' || coalesce(v_distance, '') then return '{"status": "changed"}'; end if;
  update public.profiles p set units = coalesce(p_weight, p.units), distance_unit = coalesce(p_distance, p.distance_unit)
  where p.id = (select auth.uid());
  return '{"status": "saved"}';
end;
$$;

revoke execute on function private.assistant_coach_guard(uuid), private.assistant_swap_states(uuid), private.assistant_swaps_mark(uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.assistant_client_swaps(uuid, uuid), public.assistant_swaps_overview(uuid), public.assistant_my_units(uuid),
  public.assistant_set_client_swaps(uuid, uuid, boolean), public.assistant_swaps_on_for_all(uuid, boolean, text),
  public.assistant_set_my_units(uuid, text, text, text) from public, anon, service_role;
grant execute on function public.assistant_client_swaps(uuid, uuid), public.assistant_swaps_overview(uuid), public.assistant_my_units(uuid),
  public.assistant_set_client_swaps(uuid, uuid, boolean), public.assistant_swaps_on_for_all(uuid, boolean, text),
  public.assistant_set_my_units(uuid, text, text, text) to authenticated;

comment on function public.assistant_client_swaps(uuid, uuid) is 'Sova''s card: may this client swap workouts now. Never sent to the model.';
comment on function public.assistant_swaps_overview(uuid) is 'Sova''s card: clients with workout swaps off, by name, and how many have them on. Never sent to the model.';
comment on function public.assistant_my_units(uuid) is 'Sova''s card: the caller''s own units. Never sent to the model.';
comment on function public.assistant_set_client_swaps(uuid, uuid, boolean) is 'The coach''s Confirm press in Sova: one client''s workout swaps on or off.';
comment on function public.assistant_swaps_on_for_all(uuid, boolean, text) is 'The coach''s Confirm press in Sova: workout swaps on for every client Sova may touch, and for new clients when ticked. The card''s mark is not checked when no client is left with swaps off.';
comment on function public.assistant_set_my_units(uuid, text, text, text) is 'The coach''s Confirm press in Sova: the caller''s own units, never anyone else''s.';
