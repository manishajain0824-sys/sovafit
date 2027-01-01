-- The coach assistant (Sova) builds and assigns a workout (design spec, section 2 item 20): the one write behind the
-- coach's Confirm press. Only adds one function. Deploy order: this migration (after 20261231240000), then
-- assistant-proxy, then the website; the old website never calls it.
--
--   assistant_create_workout   saves the draft to the coach's library and gives it to the chosen clients, all or nothing.
--
-- It runs as the coach (security invoker): save_workout, schedule_workout and share_workout_any_time keep their own
-- rules, and every table's row-level security applies. On top of those it checks again, at the press of Confirm:
--   * the coach has Sova for this workspace now (two-step sign-in included);
--   * no chosen client has turned Sova off: if one has, nothing at all is written and the answer names them;
--   * every exercise is built in or this workspace's own (row-level security alone also lets a coach who is someone's
--     client read that other coach's exercises);
--   * the day has not passed (one day of slack: the coach's own day can be behind the server's).
-- p_date null means "any day". Each target carries its own id, made once when the card is drawn, so a second press or a
-- retry after a lost answer changes nothing. A workout that is already in the library (giving it to one more client, or
-- one more day) is given as it is now and never written over.
set lock_timeout = '5s';

create function public.assistant_create_workout(p_workspace uuid, p_doc jsonb, p_date date, p_targets jsonb)
returns jsonb
language plpgsql volatile security invoker set search_path = '' as $$
declare
  v_id uuid := (p_doc ->> 'id')::uuid;
  v_clients uuid[];
  v_off uuid[];
  v_target record;
begin
  if p_workspace is null or public.my_assistant_workspace() is distinct from p_workspace then
    raise exception 'no_access' using errcode = '42501';
  end if;
  if v_id is null or jsonb_typeof(p_targets) is distinct from 'array' then
    raise exception 'A workout and its clients are required' using errcode = '22004';
  end if;
  if jsonb_array_length(p_targets) not between 1 and 20 then
    raise exception 'Choose 1 to 20 clients' using errcode = '22023';
  end if;
  select array_agg(distinct t.client_id) into v_clients
  from jsonb_to_recordset(p_targets) as t(client_id uuid, new_id uuid)
  where t.client_id is not null and t.new_id is not null;
  if coalesce(cardinality(v_clients), 0) <> jsonb_array_length(p_targets) then
    raise exception 'Each client is chosen once, with an id' using errcode = '22023';
  end if;
  if p_date < current_date - 1 then
    raise exception 'That day has passed' using errcode = '22023', hint = 'past_day';
  end if;

  -- Two presses at the same moment wait for each other; the second finds the first one's rows.
  perform pg_advisory_xact_lock(hashtextextended('assistant_create_workout:' || v_id::text, 0));

  v_off := public.assistant_ids_off(p_workspace, v_clients);
  if cardinality(v_off) > 0 then
    return jsonb_build_object('status', 'off', 'off', to_jsonb(v_off));
  end if;

  if not exists (select 1 from public.workouts w where w.id = v_id and w.workspace_id = p_workspace and w.client_id is null) then
    if exists (
      select 1
      from jsonb_path_query(p_doc, '$.blocks[*].exercises[*]') as e(doc)
      cross join lateral (
        select e.doc ->> 'exerciseId' as id
        union all
        select s.doc ->> 'exerciseId' from jsonb_path_query(e.doc, '$.substitutes[*]') as s(doc)
      ) used
      where not exists (
        select 1 from public.exercises x
        where x.id = used.id::uuid and (x.workspace_id is null or x.workspace_id = p_workspace)
      )
    ) then
      raise exception 'An exercise is not in this library' using errcode = '23503', hint = 'not_in_library';
    end if;
    -- The draft's "each side" and kg choices are not the coach's own choices for next time.
    perform public.save_workout(p_workspace, p_doc || '{"rememberChoices": false}'::jsonb);
  end if;

  for v_target in select t.client_id, t.new_id from jsonb_to_recordset(p_targets) as t(client_id uuid, new_id uuid) order by t.client_id loop
    if p_date is null then
      perform public.share_workout_any_time(v_target.new_id, v_id, v_target.client_id);
    else
      perform public.schedule_workout(v_target.new_id, v_id, v_target.client_id, p_date);
    end if;
  end loop;
  return jsonb_build_object('status', 'assigned', 'off', '[]'::jsonb);
end;
$$;
comment on function public.assistant_create_workout(uuid, jsonb, date, jsonb) is
  'Sova''s Confirm press: saves one draft workout to the library and gives it to 1 to 20 clients on a day (null = any '
  'day), as the signed-in coach, all or nothing. {"status": "assigned"}, or {"status": "off", "off": [ids]} with nothing written.';

revoke execute on function public.assistant_create_workout(uuid, jsonb, date, jsonb) from public, anon, service_role;
grant execute on function public.assistant_create_workout(uuid, jsonb, date, jsonb) to authenticated;
