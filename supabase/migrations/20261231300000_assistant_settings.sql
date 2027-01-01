-- The coach assistant (Sova) changes a client's calories by chat (design spec, section 2 item 20): what it reads for
-- its cards, and the three writes behind the coach's Confirm press. Only adds functions; no table, policy or existing
-- function changes. Deploy order: this migration (after 20261231280000), then assistant-proxy, then the website; the
-- old website never calls any of it.
--
--   assistant_settings_client     for the cards only, never for the model: one client's daily target, lowest calories,
--                                 week plans, temporary goals, planned workout days and running meal plan
--   assistant_set_calories        the daily calories, and nothing else of the target
--   assistant_set_temporary_goal  other daily calories between two dates
--   assistant_set_week_plan       more calories on 1 to 3 weekdays, the same week total
--
-- Security definer, because the checks below are private functions. Each one checks who is asking itself: Sova on for
-- this coach's workspace now (two-step sign-in included), a current client of it. The writes go through the functions
-- the nutrition page uses (set_nutrition_targets, save_nutrition_temp_goal, save_nutrition_week_plan), which check the
-- coach again and keep their own rules, and no other setting can be reached: not the grams, not the lowest calories.
-- At the press of Confirm nothing is written when:
--   * the client has turned Sova off                                         {"status": "off"}
--   * their target, lowest calories, week plans or temporary goals changed since the card was drawn (`mark`)
--                                                                            {"status": "changed"}
--   * the first day has passed on the client's own calendar                  {"status": "past"}
--   * the calories are below the client's lowest, or a quarter or more under the usual, and the coach did not tick
--     "I've checked this is safe for this client"                            error, hint not_checked
-- Safe to send again: a client who already has exactly this answers {"status": "saved"} and nothing is written twice.
set lock_timeout = '5s';

-- Who may ask, in one place for all four.
create function private.assistant_settings_guard(p_workspace uuid, p_client uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or p_workspace is null or public.my_assistant_workspace() is distinct from p_workspace
     or not public.is_coach_of(p_workspace)
     or p_workspace = any ((select public.coach_locked_workspaces())::uuid[]) then
    raise exception 'no_access' using errcode = '42501';
  end if;
  if p_client is null or public.is_client_in(p_workspace, p_client) is not true then
    raise exception 'client_not_allowed' using errcode = '42501';
  end if;
end;
$$;

-- Everything a card's numbers come from. The meal plan is only mentioned, so it is not part of it.
create function private.assistant_settings_mark(p_workspace uuid, p_client uuid) returns text
language sql stable security definer set search_path = '' as $$
  select md5(concat_ws('|',
    (select jsonb_build_array(t.calories, t.protein_g, t.carbs_g, t.fat_g, t.min_calories)::text
      from public.nutrition_targets t where t.workspace_id = p_workspace and t.client_id = p_client),
    (select jsonb_agg(to_jsonb(p) - '{updated_at,updated_by,created_at,created_by,note,hints_on,positive_on}'::text[] order by p.effective_from)::text
      from public.nutrition_week_plans p
      where p.workspace_id = p_workspace and p.client_id = p_client and p.effective_from >= coalesce((
        select max(q.effective_from) from public.nutrition_week_plans q
        where q.workspace_id = p_workspace and q.client_id = p_client
          and q.effective_from <= public.client_today(p_client, p_workspace)), '-infinity')),
    (select jsonb_agg(to_jsonb(g) - '{updated_at,updated_by,created_at,created_by,label}'::text[] order by g.starts_on)::text
      from public.nutrition_temp_goals g
      where g.workspace_id = p_workspace and g.client_id = p_client and g.ends_on >= public.client_today(p_client, p_workspace))));
$$;

-- The first half of every Confirm: an answer that stops it, or null to go on. Takes the lock every goal change takes, so
-- nothing moves between this check and the write.
create function private.assistant_settings_stop(p_workspace uuid, p_client uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.assistant_settings_guard(p_workspace, p_client);
  if cardinality(public.assistant_ids_off(p_workspace, array[p_client])) > 0 then
    return jsonb_build_object('status', 'off', 'off', jsonb_build_array(p_client));
  end if;
  if private.is_paused(p_workspace, p_client) then
    raise exception 'client_paused' using errcode = 'PT429', hint = 'client_paused',
      detail = 'This client is paused. Unpause them (or upgrade) to edit their plan.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('nutrition_goal:' || p_client::text, 0));
  return null;
end;
$$;

-- The coach's tick. 0.75 = 1 - SETTINGS_BIG_DROP in packages/shared/src/assistant/settings-draft.ts.
create function private.assistant_settings_checked(p_calories numeric, p_usual numeric, p_min numeric, p_checked boolean) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_checked is not true and (p_calories < greatest(1200, coalesce(p_min, 0)) or p_calories <= p_usual * 0.75) then
    raise exception 'Tick that this is safe for this client first.' using errcode = '22023', hint = 'not_checked';
  end if;
end;
$$;

create function public.assistant_settings_client(p_workspace uuid, p_client uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date;
begin
  perform private.assistant_settings_guard(p_workspace, p_client);
  if public.assistant_client_allowed(p_workspace, p_client) is not true then
    raise exception 'client_not_allowed' using errcode = '42501';
  end if;
  v_today := public.client_today(p_client, p_workspace);
  return jsonb_build_object(
    'today', v_today,
    'target', (select jsonb_build_object('calories', t.calories, 'protein_g', t.protein_g, 'carbs_g', t.carbs_g, 'fat_g', t.fat_g, 'min_calories', t.min_calories)
      from public.nutrition_targets t where t.workspace_id = p_workspace and t.client_id = p_client),
    'plans', coalesce((select jsonb_agg(to_jsonb(p) - '{id,workspace_id,client_id,updated_at,updated_by,created_at,created_by,note,hints_on,positive_on}'::text[] order by p.effective_from)
      from public.nutrition_week_plans p
      where p.workspace_id = p_workspace and p.client_id = p_client and p.effective_from >= coalesce((
        select max(q.effective_from) from public.nutrition_week_plans q
        where q.workspace_id = p_workspace and q.client_id = p_client and q.effective_from <= v_today), '-infinity')), '[]'),
    'temps', coalesce((select jsonb_agg(to_jsonb(g) - '{id,workspace_id,client_id,updated_at,updated_by,created_at,created_by,label}'::text[] order by g.starts_on)
      from public.nutrition_temp_goals g
      where g.workspace_id = p_workspace and g.client_id = p_client and g.ends_on >= v_today), '[]'),
    'training', coalesce((select jsonb_agg(distinct w.scheduled_on) from public.workouts w
      where w.workspace_id = p_workspace and w.client_id = p_client and w.scheduled_on between v_today and v_today + 70), '[]'),
    'meal', (select jsonb_build_object('name', p.name, 'average', (select round(avg((d.value ->> 'kcal')::numeric)) from jsonb_each(v.totals) d))
      from public.client_meal_plans a
      join public.meal_plans p on p.id = a.plan_id
      join public.meal_plan_versions v on v.id = a.version_id
      where a.workspace_id = p_workspace and a.client_id = p_client and v_today between a.starts_on and a.ends_on
      order by a.starts_on desc, a.id limit 1),
    'mark', private.assistant_settings_mark(p_workspace, p_client));
end;
$$;
comment on function public.assistant_settings_client(uuid, uuid) is
  'Sova''s settings cards (never sent to the model): one client''s target, lowest calories, week plans and temporary '
  'goals from today, workout days and running meal plan. `mark` changes when a number on the card could.';

create function public.assistant_set_calories(p_workspace uuid, p_client uuid, p_calories integer, p_mark text, p_checked boolean)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_stop jsonb := private.assistant_settings_stop(p_workspace, p_client);
  v_t public.nutrition_targets%rowtype;
begin
  if v_stop is not null then return v_stop; end if;
  if p_calories is null or p_calories not between 500 and 8000 then
    raise exception 'Enter calories from 500 to 8,000.' using errcode = '22023', hint = 'bad_calories';
  end if;
  select * into v_t from public.nutrition_targets t where t.workspace_id = p_workspace and t.client_id = p_client;
  if v_t.calories = p_calories then return '{"status": "saved"}'; end if;
  if p_mark is distinct from private.assistant_settings_mark(p_workspace, p_client) then return '{"status": "changed"}'; end if;
  perform private.assistant_settings_checked(p_calories, v_t.calories, v_t.min_calories, p_checked);
  perform public.set_nutrition_targets(p_workspace, p_client, p_calories, v_t.protein_g, v_t.carbs_g, v_t.fat_g);
  return '{"status": "saved"}';
end;
$$;
comment on function public.assistant_set_calories(uuid, uuid, integer, text, boolean) is
  'Sova''s Confirm press: one client''s daily calories, as the signed-in coach. saved, off or changed; the last two wrote nothing.';

create function public.assistant_set_temporary_goal(p_workspace uuid, p_client uuid, p_calories integer, p_starts_on date, p_ends_on date, p_mark text, p_checked boolean)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_stop jsonb := private.assistant_settings_stop(p_workspace, p_client);
  v_t public.nutrition_targets%rowtype;
begin
  if v_stop is not null then return v_stop; end if;
  if p_calories is null or p_calories not between 500 and 8000 then
    raise exception 'Enter calories from 500 to 8,000.' using errcode = '22023', hint = 'bad_calories';
  end if;
  if exists (select 1 from public.nutrition_temp_goals g where g.workspace_id = p_workspace and g.client_id = p_client
      and g.starts_on = p_starts_on and g.ends_on = p_ends_on and g.calories = p_calories and g.pattern = 'linear') then
    return '{"status": "saved"}';
  end if;
  if p_starts_on < public.client_today(p_client, p_workspace) then return '{"status": "past"}'; end if;
  if p_mark is distinct from private.assistant_settings_mark(p_workspace, p_client) then return '{"status": "changed"}'; end if;
  select * into v_t from public.nutrition_targets t where t.workspace_id = p_workspace and t.client_id = p_client;
  perform private.assistant_settings_checked(p_calories, v_t.calories, v_t.min_calories, p_checked);
  perform public.save_nutrition_temp_goal(p_workspace, p_client, p_starts_on, p_ends_on, p_calories);
  return '{"status": "saved"}';
end;
$$;
comment on function public.assistant_set_temporary_goal(uuid, uuid, integer, date, date, text, boolean) is
  'Sova''s Confirm press: other daily calories for one client between two dates, as the signed-in coach. saved, off, '
  'changed or past; only saved wrote anything.';

create function public.assistant_set_week_plan(p_workspace uuid, p_client uuid, p_starts_on date, p_high_days smallint[], p_extra_carbs_g integer, p_mark text, p_checked boolean)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_stop jsonb := private.assistant_settings_stop(p_workspace, p_client);
  v_old public.nutrition_week_plans%rowtype;
  v_saved jsonb;
begin
  if v_stop is not null then return v_stop; end if;
  if p_starts_on is null or extract(isodow from p_starts_on) <> 1 then
    raise exception 'A week plan starts on a Monday.' using errcode = '22023', hint = 'bad_date';
  end if;
  select * into v_old from public.nutrition_week_plans p
  where p.workspace_id = p_workspace and p.client_id = p_client and p.effective_from <= p_starts_on
  order by p.effective_from desc limit 1;
  if v_old.effective_from = p_starts_on and v_old.pattern = 'zigzag' and v_old.high_days_from = 'weekdays'
     and v_old.high_days @> p_high_days and v_old.high_days <@ p_high_days
     and v_old.extra_carbs_g = p_extra_carbs_g and v_old.extra_protein_g = 0 and v_old.extra_fat_g = 0 then
    return '{"status": "saved"}';
  end if;
  if p_starts_on < public.client_today(p_client, p_workspace) then return '{"status": "past"}'; end if;
  if p_mark is distinct from private.assistant_settings_mark(p_workspace, p_client) then return '{"status": "changed"}'; end if;
  -- The client's card switches and the coach's note stay as they are.
  v_saved := public.save_nutrition_week_plan(p_workspace, p_client, p_starts_on,
    jsonb_build_object('pattern', 'zigzag', 'highDays', to_jsonb(p_high_days), 'extra', jsonb_build_object('protein', 0, 'carbs', p_extra_carbs_g, 'fat', 0)),
    coalesce(v_old.hints_on, false), coalesce(v_old.positive_on, true), coalesce(v_old.note, ''));
  -- After the save, which knows the lowest day; raising undoes it.
  if p_checked is not true and (v_saved ->> 'under_minimum')::boolean is not false then
    raise exception 'Tick that this is safe for this client first.' using errcode = '22023', hint = 'not_checked';
  end if;
  return '{"status": "saved"}';
end;
$$;
comment on function public.assistant_set_week_plan(uuid, uuid, date, smallint[], integer, text, boolean) is
  'Sova''s Confirm press: more carbs on 1 to 3 weekdays and the same week total, from a Monday, as the signed-in coach. '
  'saved, off, changed or past; only saved wrote anything.';

revoke execute on function private.assistant_settings_guard(uuid, uuid), private.assistant_settings_mark(uuid, uuid),
  private.assistant_settings_stop(uuid, uuid), private.assistant_settings_checked(numeric, numeric, numeric, boolean)
  from public, anon, authenticated, service_role;
revoke execute on function public.assistant_settings_client(uuid, uuid), public.assistant_set_calories(uuid, uuid, integer, text, boolean),
  public.assistant_set_temporary_goal(uuid, uuid, integer, date, date, text, boolean),
  public.assistant_set_week_plan(uuid, uuid, date, smallint[], integer, text, boolean) from public, anon, service_role;
grant execute on function public.assistant_settings_client(uuid, uuid), public.assistant_set_calories(uuid, uuid, integer, text, boolean),
  public.assistant_set_temporary_goal(uuid, uuid, integer, date, date, text, boolean),
  public.assistant_set_week_plan(uuid, uuid, date, smallint[], integer, text, boolean) to authenticated;
