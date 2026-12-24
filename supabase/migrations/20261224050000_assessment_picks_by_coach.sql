-- Suggested workout: who picked each exercise, and that the workout was saved at all (review of #841, 24 Dec 2026).
-- 1. assessment_exercise_picks.by_coach: the coach chose this exercise (added it or swapped it in). False: the app
--    picked it, so when a draft is opened again after a new flag, one that now conflicts can be dropped. Rows saved
--    before this column count as picked by the app.
-- 2. assessments.picks_saved_at: when a draft's picks were last saved. A coach who removed every exercise leaves no pick
--    rows, which looks the same as "never saved" without it.
-- 3. save_assessment_picks takes an optional "by_coach" per pick; a call without it (the web app before this change)
--    still works. Everything else in it is as in 20261224020000_assessment_picks_without_client.sql.
-- Additive: no row, policy or trigger is changed or removed. by_coach is covered by the table's existing grants and
-- policies; picks_saved_at by assessments' existing select grant and policies, plus the column grant below (the function
-- runs as the caller).

alter table public.assessment_exercise_picks add column by_coach boolean not null default false;
alter table public.assessments add column picks_saved_at timestamptz;
grant update (picks_saved_at) on public.assessments to authenticated;

create or replace function public.save_assessment_picks(p_assessment_id uuid, p_picks jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_ws uuid;
  v_status text;
begin
  if jsonb_typeof(p_picks) is distinct from 'array' or jsonb_array_length(p_picks) > 60 then
    raise exception 'The picks are not valid.' using errcode = '22023';
  end if;
  select a.workspace_id, a.status into v_ws, v_status from public.assessments a
    where a.id = p_assessment_id and public.is_coach_of(a.workspace_id)
      and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id));
  if v_ws is null then
    raise exception 'These picks can''t be changed.' using errcode = '42501';
  end if;
  delete from public.assessment_exercise_picks where assessment_id = p_assessment_id;
  insert into public.assessment_exercise_picks (assessment_id, workspace_id, muscle_id, status, exercise_id, position, by_coach)
    select p_assessment_id, v_ws, p.muscle_id, p.status, p.exercise_id, (p.n - 1)::smallint, coalesce(p.by_coach, false)
    from rows from (jsonb_to_recordset(p_picks) as (muscle_id text, status text, exercise_id uuid, by_coach boolean)) with ordinality
      as p(muscle_id, status, exercise_id, by_coach, n);
  -- Drafts only: a finished assessment's row can't change, and only a draft is worked out again.
  if v_status = 'draft' then
    begin
      update public.assessments set picks_saved_at = now() where id = p_assessment_id and status = 'draft';
    exception when sqlstate 'PT429' then
      -- A paused client's assessment row can't change (billing_pause_guard). Their picks are saved as before.
      null;
    end;
  end if;
end;
$$;
revoke execute on function public.save_assessment_picks(uuid, jsonb) from public, anon;
grant execute on function public.save_assessment_picks(uuid, jsonb) to authenticated;
