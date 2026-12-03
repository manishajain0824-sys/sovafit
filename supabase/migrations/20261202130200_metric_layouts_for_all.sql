-- Client metrics, part 3: the coach shows a one-client metric for all clients, and a client reads their Metrics layout
-- (2026-12-02).
--
-- 1. private.append_metric_to_layouts(ws, key, unhide): puts a tile key on the layouts of the workspace. With no default
--    row yet, it first adds one (the standard six, then the key), so the new tile shows for clients without their own
--    layout. A row that doesn't list the key gets it at the end of its order. With unhide (a metric just widened from
--    one client), every row also stops hiding it; without (an all-client metric shown again), a row that hides it is
--    left alone, so a tile the coach hid stays hidden. A row that would go past 100 keys refuses the whole call (23514).
-- 2. public.show_custom_metric_for_all(id): the coach of the metric's workspace turns a coach-made one-client metric
--    into an all-client one and appends it to every layout, in one call, so it all happens or none of it does (a name
--    clash, 23505, or a full layout, 23514, leaves the metric one-client and the layouts as they were). A client-made
--    metric stays its client's (42501); an archived one is refused (23514). For a metric that is already all-client
--    (one the coach just added for all clients, or a repeat call) it only adds the tile to layouts that neither show
--    nor hide it, so a tile the coach hid stays hidden.
-- 3. public.my_metric_layout(ws): a current client of the workspace reads the layout that applies to them, their own
--    row or else the coach's default, as {"order": [...], "hidden": [...]}; null when there is neither. They never read
--    another client's row; anyone who is not a current client of the workspace (coaches too) gets null.
--
-- Access
--   coaches of the workspace  show_custom_metric_for_all (is_coach_of, so the secure-session check applies).
--   clients of the workspace  my_metric_layout, their own layout or the default only.
--   everyone else             nothing: other workspaces, other clients, anon. The private helper is callable by no role.

-- 1. Append a key to every layout of a workspace ------------------------------------------------------------------------

create function private.append_metric_to_layouts(p_workspace uuid, p_key text, p_unhide boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.metric_layouts (workspace_id, client_id, tile_order)
  values (p_workspace, null,
    array['weight_kg', 'body_fat_pct', 'smm_kg', 'vo2_max', 'waist_cm', 'resting_hr_bpm', p_key])
  on conflict (workspace_id, client_id) do nothing;

  -- The rows that gain the key: not in their order, and (unless unhiding) not hidden either.
  if exists (
    select 1 from public.metric_layouts l
    where l.workspace_id = p_workspace
      and not (p_key = any (l.tile_order))
      and (p_unhide or not (p_key = any (l.hidden)))
      and cardinality(l.tile_order) >= 100
  ) then
    raise exception 'A client''s Metrics layout is full (100 tiles).' using errcode = '23514';
  end if;

  update public.metric_layouts l
  set tile_order = case when p_key = any (l.tile_order) then l.tile_order else l.tile_order || p_key end,
      hidden = case when p_unhide then array_remove(l.hidden, p_key) else l.hidden end
  where l.workspace_id = p_workspace
    and case when p_unhide then not (p_key = any (l.tile_order)) or p_key = any (l.hidden)
      else not (p_key = any (l.tile_order)) and not (p_key = any (l.hidden)) end;
end;
$$;
revoke execute on function private.append_metric_to_layouts(uuid, text, boolean) from public, anon, authenticated, service_role;

-- 2. Show a metric for all clients ---------------------------------------------------------------------------------------

create function public.show_custom_metric_for_all(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_cm public.custom_metrics;
begin
  -- Lock the metric (only once the caller may change it) so a concurrent rename or archive waits for this call.
  select * into v_cm from public.custom_metrics c
  where c.id = p_id and public.is_coach_of(c.workspace_id)
  for update;
  -- An unknown metric and one of another workspace get the same answer, so nothing is learned about other workspaces.
  if not found then
    raise exception 'You cannot change this metric.' using errcode = '42501';
  end if;
  if v_cm.created_by_role <> 'coach' then
    raise exception 'Metrics a client made stay theirs.' using errcode = '42501';
  end if;
  if v_cm.archived_at is not null then
    raise exception 'The metric is archived.' using errcode = '23514';
  end if;

  -- The name check (23505) runs in private.custom_metrics_before_write: auth.uid() is still the calling coach.
  if v_cm.client_id is not null then
    update public.custom_metrics c set client_id = null where c.id = p_id;
  end if;
  -- Widened just now: every layout shows it. Already all-client (just added, or shown again): layouts that hide it keep
  -- hiding it.
  perform private.append_metric_to_layouts(v_cm.workspace_id, 'custom:' || p_id, v_cm.client_id is not null);
end;
$$;
revoke execute on function public.show_custom_metric_for_all(uuid) from public, anon;
grant execute on function public.show_custom_metric_for_all(uuid) to authenticated;

-- 3. A client's layout ---------------------------------------------------------------------------------------------------

create function public.my_metric_layout(p_workspace uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_client_in(p_workspace, (select auth.uid())) then (
    select jsonb_build_object('order', to_jsonb(l.tile_order), 'hidden', to_jsonb(l.hidden))
    from public.metric_layouts l
    where l.workspace_id = p_workspace and (l.client_id = (select auth.uid()) or l.client_id is null)
    -- The client's own row first, then the default.
    order by l.client_id nulls last
    limit 1
  ) end;
$$;
revoke execute on function public.my_metric_layout(uuid) from public, anon;
grant execute on function public.my_metric_layout(uuid) to authenticated;
