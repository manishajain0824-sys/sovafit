-- Exercise picks for an in-person assessment with no client yet (plan 2026-12-23 "assessment workout for everyone").
-- The coach can now keep a suggested workout with an assessment of someone not in the app: the picks (keyed by the
-- assessment) may be written while the assessment has no client, by the workspace's coaches only. Once it is linked
-- ("Add to client"), today's rule applies again: only while the person is a current client (a removed client's stay
-- read-only). Add to client and Undo move nothing: the picks follow the assessment id.
-- Same "client_id is null or current client" rule the muscle marks, checks and flags already use
-- (20261124200000_assessments_in_person.sql). Unchanged: the select policy (workspace coaches only), the exercise
-- check (built-in or the same workspace's), finished findings stay locked (save_assessment_review needs a draft).
-- Additive: no table, column or row is changed or removed. Policies keep the once-per-query helper form
-- (20261130010000_rls_helpers_once_per_query.sql).

alter policy assessment_exercise_picks_insert on public.assessment_exercise_picks
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = assessment_exercise_picks.assessment_id) AND (a.workspace_id = assessment_exercise_picks.workspace_id) AND ((a.client_id IS NULL) OR (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id))))))) AND (EXISTS ( SELECT 1
   FROM public.exercises e
  WHERE ((e.id = assessment_exercise_picks.exercise_id) AND ((e.workspace_id IS NULL) OR (e.workspace_id = assessment_exercise_picks.workspace_id)))))));

alter policy assessment_exercise_picks_delete on public.assessment_exercise_picks
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = assessment_exercise_picks.assessment_id) AND (a.workspace_id = assessment_exercise_picks.workspace_id) AND ((a.client_id IS NULL) OR (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id)))))))));

-- save_assessment_picks: as before, and also for an assessment with no client. Security invoker: under RLS only the
-- workspace's coaches see an unlinked assessment, and the policies above check every row again.
create or replace function public.save_assessment_picks(p_assessment_id uuid, p_picks jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  v_ws uuid;
begin
  if jsonb_typeof(p_picks) is distinct from 'array' or jsonb_array_length(p_picks) > 60 then
    raise exception 'The picks are not valid.' using errcode = '22023';
  end if;
  select a.workspace_id into v_ws from public.assessments a
    where a.id = p_assessment_id and public.is_coach_of(a.workspace_id)
      and (a.client_id is null or public.is_client_in(a.workspace_id, a.client_id));
  if v_ws is null then
    raise exception 'These picks can''t be changed.' using errcode = '42501';
  end if;
  delete from public.assessment_exercise_picks where assessment_id = p_assessment_id;
  insert into public.assessment_exercise_picks (assessment_id, workspace_id, muscle_id, status, exercise_id, position)
    select p_assessment_id, v_ws, p.muscle_id, p.status, p.exercise_id, (p.n - 1)::smallint
    from rows from (jsonb_to_recordset(p_picks) as (muscle_id text, status text, exercise_id uuid)) with ordinality
      as p(muscle_id, status, exercise_id, n);
end;
$$;
revoke execute on function public.save_assessment_picks(uuid, jsonb) from public, anon;
grant execute on function public.save_assessment_picks(uuid, jsonb) to authenticated;
