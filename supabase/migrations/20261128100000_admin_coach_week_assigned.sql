-- Coaches / Overview "This week": "built" counted every workout the coach created with no program assignment, so
-- single workouts put on a client's calendar (schedule_workout copies: client_id set, assignment_id null) counted as
-- "built", and "assigned" only counted whole programs.
-- Now:
--   workouts_built_week: library workouts only (client_id is null);
--   workouts_assigned_week (new): single workouts the coach put on clients' calendars (copies not from a program);
--   programs_assigned_week: unchanged (program assignments);
--   clients_assigned_week (new): distinct clients who got either this week.
-- The admin shows "built · (workouts + programs) assigned (N clients)". New columns go last so an admin build that
-- doesn't know them yet keeps working.

-- As in 20261120000200_admin_owner_overview.sql, with the fixes above.
drop function public.admin_coaches();
create function public.admin_coaches()
returns table (user_id uuid, name text, workspace_id uuid, workspace_name text, created_at timestamptz, clients integer,
  last_active timestamptz, workouts_built_week integer, programs_assigned_week integer, health text,
  role public.member_role, is_test boolean, workouts_assigned_week integer, clients_assigned_week integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_week timestamptz;
begin
  perform private.admin_require('readonly');
  v_week := private.admin_week_start();
  return query
  select x.user_id, x.name, x.workspace_id, x.workspace_name, x.created_at, x.clients, x.last_active,
    x.workouts_built_week, x.programs_assigned_week, private.admin_coach_health(x.last_active), x.role, x.is_test,
    x.workouts_assigned_week, x.clients_assigned_week
  from (
    select m.user_id, private.admin_name(m.user_id) as name, m.workspace_id, w.name as workspace_name, m.created_at,
      (select count(*)::integer from public.workspace_members c
       where c.workspace_id = m.workspace_id and c.role = 'client') as clients,
      private.admin_coach_last_active(m.user_id, m.workspace_id) as last_active,
      (select count(*)::integer from public.workouts wo
       where wo.workspace_id = m.workspace_id and wo.created_by = m.user_id and wo.client_id is null
         and wo.created_at >= v_week) as workouts_built_week,
      (select count(*)::integer from public.program_assignments pa
       where pa.workspace_id = m.workspace_id and pa.created_by = m.user_id
         and pa.created_at >= v_week) as programs_assigned_week,
      (select count(*)::integer from public.workouts wo
       where wo.workspace_id = m.workspace_id and wo.created_by = m.user_id and wo.client_id is not null
         and wo.assignment_id is null and wo.created_at >= v_week) as workouts_assigned_week,
      (select count(distinct a.client_id)::integer from (
         select wo.client_id from public.workouts wo
         where wo.workspace_id = m.workspace_id and wo.created_by = m.user_id and wo.client_id is not null
           and wo.assignment_id is null and wo.created_at >= v_week
         union all
         select pa.client_id from public.program_assignments pa
         where pa.workspace_id = m.workspace_id and pa.created_by = m.user_id and pa.created_at >= v_week) a
      ) as clients_assigned_week,
      m.role, w.is_test
    from public.workspace_members m
    join public.workspaces w on w.id = m.workspace_id
    where m.role in ('owner', 'staff')
  ) x
  order by x.name, x.workspace_name;
end;
$$;
revoke execute on function public.admin_coaches() from public, anon, authenticated;
grant execute on function public.admin_coaches() to authenticated;
