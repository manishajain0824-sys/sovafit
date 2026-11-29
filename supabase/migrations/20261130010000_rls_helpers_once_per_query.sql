-- Row-level security: answer "who is the caller allowed to see" once per query instead of once per row.
--
-- Why: the policies called security definer helpers with a row's column as the argument, e.g.
-- `is_coach_of(workspace_id) or (client_id = (select auth.uid()) and is_client_in(workspace_id, client_id))`. Postgres
-- can neither inline such a function nor compute it once, so every row (every log block, exercise, set, reaction,
-- profile, ...) paid two or three extra index lookups plus a function call. The iPhone load report (29 Nov) measured
-- this at about 10x the work of the query itself (hub log trees 19 ms vs 1.7 ms; community feed 52 ms vs ~10 ms), and it
-- grows with every logged set.
--
-- How: each helper gets a set-returning twin that lists, for the caller only, the ids the yes/no helper says yes to.
-- Policies compare the row's column with that list inside `(select ...)`, which Postgres runs once per statement (an
-- "initplan") and then checks each row against an in-memory array:
--   is_coach_of(ws)            ->  ws = any ((select public.my_coach_workspaces())::uuid[])
--   is_member_of(ws)           ->  ws = any ((select public.my_workspaces())::uuid[])
--   is_client_in(ws, me)       ->  ws = any ((select public.my_client_workspaces())::uuid[])   (the row's client is the caller)
--   is_client_in(ws, c)        ->  (c = me and ws = any (my_client_workspaces)) or (ws = any (my_coach_workspaces) and is_client_in(ws, c))
--   can_view_community(c)      ->  c = any ((select public.my_viewable_communities())::uuid[])
--   not has_blocked(ws, u)     ->  not (u = any ((select public.my_blocked_people())::uuid[]) and has_blocked(ws, u))
--   can_read_profile(p)        ->  p = any ((select public.readable_people())::uuid[])
--   can_see_person(p)          ->  p = any ((select public.visible_people())::uuid[])             (also the community_profiles view)
--   can_read_conversation(c)   ->  c = any ((select public.my_readable_conversations())::uuid[])
--   is_coach_anywhere()        ->  (select public.is_coach_anywhere())
--
-- Who can see or write what does not change. Each list is exactly the set of arguments for which the old helper returns
-- true (same tables, same two-step rule; supabase/tests/rls_set_helpers.test.sql compares them case by case), and every
-- policy keeps its shape: same roles, same commands, same AND/OR structure, only the helper calls are swapped. The rules
-- that still need a per-row probe ("is this other person a client of that workspace", "did I block this person in this
-- workspace") keep calling the old helper, but only for rows the list check has already narrowed to (a workspace the
-- caller coaches; a person the caller blocked somewhere), so the common case never reaches it.
--
-- Not touched: every RESTRICTIVE policy (the coach two-step wall, coach_two_step, already computes
-- coach_locked_workspaces() once per statement), the old helpers themselves (security definer RPCs keep using them),
-- and policies whose helpers take a storage path or check a single row being written (exercise_usable_in,
-- can_post_to_conversation, can_access_*_photo, ...).
--
-- The policy texts below were generated from pg_policies by mechanical substitution of the calls listed above
-- (scripts/rls-policy-rewrite.py) and are otherwise the expressions as Postgres stores them today (schema-qualified).
--
-- Also: an index on community_reactions(post_id). The feed embeds a post's reactions by post_id; the only post_id index
-- was partial (comment_id is null), so each post's reactions were a sequential scan.
--
-- For future policies: use the set helpers, not the per-row ones. Write `workspace_id = any ((select
-- public.my_coach_workspaces())::uuid[])` instead of `public.is_coach_of(workspace_id)`, and for a client's own row
-- `client_id = (select auth.uid()) and workspace_id = any ((select public.my_client_workspaces())::uuid[])` (same for
-- my_workspaces, my_viewable_communities, readable_people, visible_people, my_readable_conversations). The `::uuid[]`
-- cast is required: without it `any ((select ...))` is parsed as a subquery and fails. supabase/tests/
-- rls_set_helpers.test.sql fails when a permissive policy calls is_coach_of, is_member_of, can_view_community,
-- can_read_profile, can_see_person or can_read_conversation directly.
--
-- ALTER POLICY takes an ACCESS EXCLUSIVE lock on each table (about 70) until commit: give up after 3 s rather than
-- queue the app's traffic behind a long-running query. If it times out, rerun the deploy.
set local lock_timeout = '3s';

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. The set helpers. Each answers only about the caller (auth.uid()), so like coach_locked_workspaces() they live in
--    public (row-level security runs as the caller, and the private schema is closed to signed-in users) and exposing
--    them as RPCs reveals nothing the caller couldn't already read. Stable, search_path '' and every name qualified.
-- ---------------------------------------------------------------------------------------------------------------------

-- The workspaces where is_coach_of() is true: the caller is owner or staff, and (two-step) the session is one the coach
-- website vouched for, or the kill switch is off. Mirror of coach_locked_workspaces(), which lists the others.
create function public.my_coach_workspaces() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(m.workspace_id), '{}'::uuid[])
  from public.workspace_members m
  where m.user_id = (select auth.uid()) and m.role in ('owner', 'staff')
    and (select private.coach_secure_session());
$$;

-- The workspaces where the caller is a client (is_client_in(ws, caller)). Runs as the caller: the caller always reads
-- their own workspace_members rows (workspace_members_select and its coach_two_step policy both let user_id = caller).
create function public.my_client_workspaces() returns uuid[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(m.workspace_id), '{}'::uuid[])
  from public.workspace_members m
  where m.user_id = (select auth.uid()) and m.role = 'client';
$$;

-- The workspaces where is_member_of() is true: any role. Runs as the caller, for the same reason as above.
create function public.my_workspaces() returns uuid[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(m.workspace_id), '{}'::uuid[])
  from public.workspace_members m
  where m.user_id = (select auth.uid());
$$;

-- The communities where can_view_community() is true: of a workspace the caller coaches (two-step included), or where
-- the caller is an active member (a coach member also needs coach_session_ok()).
create function public.my_viewable_communities() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(c.id), '{}'::uuid[])
  from public.communities c
  where c.workspace_id = any ((select public.my_coach_workspaces())::uuid[])
    or exists (
      select 1 from public.community_members cm
      where cm.community_id = c.id and cm.user_id = (select auth.uid()) and cm.removed_at is null
        and (cm.role <> 'coach' or (select public.coach_session_ok()))
    );
$$;

-- Everyone the caller blocked, in any workspace: has_blocked(ws, u) can only be true for these u. Policies use it as a
-- pre-check and still ask has_blocked for the workspace, so it only has to contain every such u. Runs as the caller
-- (community_blocks_select: blocker_id = caller). Its coach_two_step policy hides blocks in a workspace the caller
-- coaches without a secure session; the rows those blocks would filter are in that same workspace and hidden by their
-- own coach_two_step policy, so nothing the caller can see changes.
create function public.my_blocked_people() returns uuid[]
language sql stable set search_path = '' as $$
  select coalesce(array_agg(distinct b.blocked_id), '{}'::uuid[])
  from public.community_blocks b
  where b.blocker_id = (select auth.uid());
$$;

-- The people whose full profile can_read_profile() opens: the caller; with a secure session, everyone in a workspace the
-- caller coaches; and the coaches (owner/staff) of a workspace the caller belongs to.
create function public.readable_people() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select array(
    select (select auth.uid()) where (select auth.uid()) is not null
    union
    select them.user_id
    from public.workspace_members me
    join public.workspace_members them on them.workspace_id = me.workspace_id
    where me.user_id = (select auth.uid())
      and case when me.role in ('owner', 'staff') then (select private.coach_secure_session())
          else them.role in ('owner', 'staff') end
  );
$$;

-- The people can_see_person() is true for: readable_people(), plus everyone is_visible_in_community() finds (people
-- the caller blocked, actors of the caller's notifications, authors of posts and comments, reactors). Like
-- is_visible_in_community, NOT a definer and with a SET clause (never inlined): the community reads run under the
-- caller's own RLS, also when called from the community_profiles view (owned by postgres). The result is the plain
-- union; each step only skips rows of people already found, so the costlier policies (comments and reactions check
-- their post) run only for people not yet in the list.
create function public.visible_people() returns uuid[]
language plpgsql stable set search_path = '' as $$
declare
  found uuid[] := public.readable_people();
begin
  found := found || array(select distinct b.blocked_id from public.community_blocks b
    where b.blocked_id <> all (found));
  found := found || array(select distinct n.actor_id from public.community_notifications n
    where n.actor_id is not null and n.actor_id <> all (found));
  found := found || array(select distinct p.author_id from public.community_posts p
    where p.author_id is not null and p.author_id <> all (found));
  found := found || array(select distinct c.author_id from public.community_comments c
    where c.author_id is not null and c.author_id <> all (found));
  found := found || array(select distinct r.user_id from public.community_reactions r
    where r.user_id is not null and r.user_id <> all (found));
  return found;
end;
$$;

-- The conversations can_read_conversation() opens: of a workspace the caller coaches (two-step included), or the
-- caller's own conversation in a workspace they belong to.
create function public.my_readable_conversations() returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(c.id), '{}'::uuid[])
  from public.conversations c
  where (c.workspace_id in (
           select m.workspace_id from public.workspace_members m
           where m.user_id = (select auth.uid()) and m.role in ('owner', 'staff'))
         and (select private.coach_secure_session()))
    or (c.client_id = (select auth.uid()) and exists (
          select 1 from public.workspace_members m where m.workspace_id = c.workspace_id and m.user_id = (select auth.uid())));
$$;

revoke execute on function public.my_coach_workspaces(), public.my_client_workspaces(), public.my_workspaces(),
  public.my_viewable_communities(), public.my_blocked_people(), public.readable_people(), public.visible_people(),
  public.my_readable_conversations()
  from public, anon;
grant execute on function public.my_coach_workspaces(), public.my_client_workspaces(), public.my_workspaces(),
  public.my_viewable_communities(), public.my_blocked_people(), public.readable_people(), public.visible_people(),
  public.my_readable_conversations()
  to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. community_profiles: same columns, same security_barrier view owned by postgres; the access check is the same set
--    as can_see_person(), computed once per query. visible_people() runs as the caller (see above).
-- ---------------------------------------------------------------------------------------------------------------------

create or replace view public.community_profiles with (security_barrier = true) as
  select p.id, p.first_name, p.last_name, p.avatar_path
  from public.profiles p
  where p.id = any ((select public.visible_people())::uuid[]);

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Index for the feed's reactions embed.
-- ---------------------------------------------------------------------------------------------------------------------

create index community_reactions_post_idx on public.community_reactions (post_id);

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. The permissive policies (generated; see the header). USING / WITH CHECK are given only where they change.
-- ---------------------------------------------------------------------------------------------------------------------

alter policy assessment_checkpoint_results_delete on public.assessment_checkpoint_results
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM (public.assessment_tests t
     JOIN public.assessments a ON ((a.id = t.assessment_id)))
  WHERE ((t.id = assessment_checkpoint_results.test_id) AND (a.status = 'draft'::text) AND ((a.client_id IS NULL) OR (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id)))))))));

alter policy assessment_checkpoint_results_insert on public.assessment_checkpoint_results
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM (public.assessment_tests t
     JOIN public.assessments a ON ((a.id = t.assessment_id)))
  WHERE ((t.id = assessment_checkpoint_results.test_id) AND (t.workspace_id = assessment_checkpoint_results.workspace_id) AND (a.status = 'draft'::text) AND ((a.client_id IS NULL) OR (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id)))))))));

alter policy assessment_checkpoint_results_select on public.assessment_checkpoint_results
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy assessment_checks_delete on public.assessment_checks
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = assessment_checks.assessment_id) AND (a.workspace_id = assessment_checks.workspace_id) AND (a.status = 'draft'::text) AND ((a.client_id IS NULL) OR (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id)))))))));

alter policy assessment_checks_insert on public.assessment_checks
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = assessment_checks.assessment_id) AND (a.workspace_id = assessment_checks.workspace_id) AND (a.status = 'draft'::text) AND ((a.client_id IS NULL) OR (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id)))))))));

alter policy assessment_checks_select on public.assessment_checks
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy assessment_cycles_delete on public.assessment_cycles
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (NOT (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE (a.cycle_id = assessment_cycles.id))))));

alter policy assessment_cycles_insert on public.assessment_cycles
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy assessment_cycles_select on public.assessment_cycles
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy assessment_exercise_picks_delete on public.assessment_exercise_picks
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = assessment_exercise_picks.assessment_id) AND (a.workspace_id = assessment_exercise_picks.workspace_id) AND (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id))))))));

alter policy assessment_exercise_picks_insert on public.assessment_exercise_picks
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = assessment_exercise_picks.assessment_id) AND (a.workspace_id = assessment_exercise_picks.workspace_id) AND (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id)))))) AND (EXISTS ( SELECT 1
   FROM public.exercises e
  WHERE ((e.id = assessment_exercise_picks.exercise_id) AND ((e.workspace_id IS NULL) OR (e.workspace_id = assessment_exercise_picks.workspace_id)))))));

alter policy assessment_exercise_picks_select on public.assessment_exercise_picks
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy assessment_measure_results_delete on public.assessment_measure_results
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM (public.assessment_tests t
     JOIN public.assessments a ON ((a.id = t.assessment_id)))
  WHERE ((t.id = assessment_measure_results.test_id) AND (a.status = 'draft'::text) AND ((a.client_id IS NULL) OR (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id)))))))));

alter policy assessment_measure_results_insert on public.assessment_measure_results
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM (public.assessment_tests t
     JOIN public.assessments a ON ((a.id = t.assessment_id)))
  WHERE ((t.id = assessment_measure_results.test_id) AND (t.workspace_id = assessment_measure_results.workspace_id) AND (a.status = 'draft'::text) AND ((a.client_id IS NULL) OR (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id)))))))));

alter policy assessment_measure_results_select on public.assessment_measure_results
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy assessment_muscle_marks_delete on public.assessment_muscle_marks
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = assessment_muscle_marks.assessment_id) AND (a.workspace_id = assessment_muscle_marks.workspace_id) AND (a.status = 'draft'::text) AND ((a.client_id IS NULL) OR (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id)))))))));

alter policy assessment_muscle_marks_insert on public.assessment_muscle_marks
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = assessment_muscle_marks.assessment_id) AND (a.workspace_id = assessment_muscle_marks.workspace_id) AND (a.status = 'draft'::text) AND ((a.client_id IS NULL) OR (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id)))))))));

alter policy assessment_muscle_marks_select on public.assessment_muscle_marks
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy assessment_templates_delete on public.assessment_templates
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy assessment_templates_insert on public.assessment_templates
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy assessment_templates_select on public.assessment_templates
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy assessment_templates_update on public.assessment_templates
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy assessment_test_definitions_select on public.assessment_test_definitions
  using (((workspace_id IS NULL) OR (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))));

alter policy assessment_tests_insert on public.assessment_tests
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = assessment_tests.assessment_id) AND (a.workspace_id = assessment_tests.workspace_id) AND (a.status = 'draft'::text) AND ((a.client_id IS NULL) OR (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id)))))))));

alter policy assessment_tests_select on public.assessment_tests
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy assessment_tests_update on public.assessment_tests
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = assessment_tests.assessment_id) AND (a.status = 'draft'::text))))))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = assessment_tests.assessment_id) AND (a.workspace_id = assessment_tests.workspace_id) AND (a.status = 'draft'::text) AND ((a.client_id IS NULL) OR (((a.client_id = ( SELECT auth.uid() AS uid)) AND (a.workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((a.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(a.workspace_id, a.client_id)))))))));

alter policy assessments_delete on public.assessments
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND ((client_id IS NULL) OR ((status = 'draft'::text) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))))));

alter policy assessments_insert on public.assessments
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND ((client_id IS NULL) OR (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))))));

alter policy assessments_select on public.assessments
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy assessments_update on public.assessments
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND ((status = 'draft'::text) OR (client_id IS NULL) OR in_person)))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND ((client_id IS NULL) OR (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))))));

alter policy award_bonus_queue_select on public.award_bonus_queue
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy awards_select on public.awards
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy body_measurements_delete on public.body_measurements
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((source = 'client'::text) AND (client_id = ( SELECT auth.uid() AS uid)) AND (entered_by = ( SELECT auth.uid() AS uid)) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))))));

alter policy body_measurements_select on public.body_measurements
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy body_metrics_delete on public.body_metrics
  using ((((entered_by_role = 'coach'::text) AND (source = 'manual'::text) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))) OR ((entered_by_role = 'client'::text) AND (client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy body_metrics_insert on public.body_metrics
  with check (((entered_by = ( SELECT auth.uid() AS uid)) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))) AND (((entered_by_role = 'coach'::text) AND (source = 'manual'::text) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))) OR ((entered_by_role = 'client'::text) AND (client_id = ( SELECT auth.uid() AS uid))))));

alter policy body_metrics_select on public.body_metrics
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy body_metrics_update on public.body_metrics
  using ((((entered_by_role = 'coach'::text) AND (source = 'manual'::text) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))) OR ((entered_by_role = 'client'::text) AND (client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))))
  with check ((((entered_by_role = 'coach'::text) AND (source = 'manual'::text) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))) OR ((entered_by_role = 'client'::text) AND (client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy client_documents_delete on public.client_documents
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy client_documents_insert on public.client_documents
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy client_documents_select on public.client_documents
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR (shared_with_client AND (client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy client_documents_update on public.client_documents
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND ((((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))) OR (NOT shared_with_client))));

alter policy client_flags_delete on public.client_flags
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy client_flags_insert on public.client_flags
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((assessment_id IS NULL) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))) OR ((assessment_id IS NOT NULL) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = client_flags.assessment_id) AND (a.workspace_id = client_flags.workspace_id) AND (a.client_id = client_flags.client_id) AND a.in_person)))) OR ((client_id IS NULL) AND (EXISTS ( SELECT 1
   FROM public.assessments a
  WHERE ((a.id = client_flags.assessment_id) AND (a.workspace_id = client_flags.workspace_id) AND (a.client_id IS NULL) AND a.in_person)))))));

alter policy client_flags_select on public.client_flags
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy client_flags_update on public.client_flags
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND ((((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))) OR (client_id IS NULL))));

alter policy client_form_answers_insert on public.client_form_answers
  with check ((EXISTS ( SELECT 1
   FROM public.client_forms f
  WHERE ((f.id = client_form_answers.form_id) AND (f.status <> 'submitted'::text) AND (((f.filled_by = 'client'::text) AND (f.client_id = ( SELECT auth.uid() AS uid))) OR ((f.filled_by = 'coach'::text) AND (f.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))))))));

alter policy client_form_answers_update on public.client_form_answers
  using ((EXISTS ( SELECT 1
   FROM public.client_forms f
  WHERE ((f.id = client_form_answers.form_id) AND (f.status <> 'submitted'::text) AND (((f.filled_by = 'client'::text) AND (f.client_id = ( SELECT auth.uid() AS uid))) OR ((f.filled_by = 'coach'::text) AND (f.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))))))))
  with check ((EXISTS ( SELECT 1
   FROM public.client_forms f
  WHERE ((f.id = client_form_answers.form_id) AND (f.status <> 'submitted'::text) AND (((f.filled_by = 'client'::text) AND (f.client_id = ( SELECT auth.uid() AS uid))) OR ((f.filled_by = 'coach'::text) AND (f.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))))))));

alter policy client_forms_delete on public.client_forms
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND ((status <> 'submitted'::text) OR (client_id IS NULL))));

alter policy client_forms_insert on public.client_forms
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND ((client_id IS NULL) OR (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))))));

alter policy client_forms_select on public.client_forms
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (filled_by = 'client'::text) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy client_forms_update on public.client_forms
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (filled_by = 'client'::text) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (filled_by = 'client'::text) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy client_goals_delete on public.client_goals
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy client_goals_insert on public.client_goals
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy client_goals_select on public.client_goals
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy client_goals_update on public.client_goals
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy client_invite_plan_items_select on public.client_invite_plan_items
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy client_invites_delete on public.client_invites
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (accepted_at IS NULL)));

alter policy client_invites_select on public.client_invites
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy client_limitations_delete on public.client_limitations
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy client_limitations_insert on public.client_limitations
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy client_limitations_select on public.client_limitations
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy client_limitations_update on public.client_limitations
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy client_notes_delete on public.client_notes
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy client_notes_insert on public.client_notes
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy client_notes_select on public.client_notes
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy client_notes_update on public.client_notes
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy client_settings_insert on public.client_settings
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((user_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, user_id)))));

alter policy client_settings_select on public.client_settings
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((user_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy client_settings_update on public.client_settings
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((user_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, user_id)))));

alter policy client_stats_select on public.client_stats
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy client_task_completions_delete on public.client_task_completions
  using ((((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))));

alter policy client_task_completions_insert on public.client_task_completions
  with check ((((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))));

alter policy client_task_completions_select on public.client_task_completions
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy client_tasks_delete on public.client_tasks
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy client_tasks_insert on public.client_tasks
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy client_tasks_select on public.client_tasks
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy client_tasks_update on public.client_tasks
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy coach_meals_insert on public.coach_meals
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy coach_meals_select on public.coach_meals
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((deleted_at IS NULL) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy coach_meals_update on public.coach_meals
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy communities_select on public.communities
  using ((id = ANY ((SELECT public.my_viewable_communities())::uuid[])));

alter policy community_comments_delete on public.community_comments
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((author_id = ( SELECT auth.uid() AS uid)) AND (community_id = ANY ((SELECT public.my_viewable_communities())::uuid[])))));

alter policy community_comments_insert on public.community_comments
  with check (((author_id = ( SELECT auth.uid() AS uid)) AND (community_id = ANY ((SELECT public.my_viewable_communities())::uuid[]))));

alter policy community_comments_select on public.community_comments
  using (((community_id = ANY ((SELECT public.my_viewable_communities())::uuid[])) AND (NOT ((author_id = ANY ((SELECT public.my_blocked_people())::uuid[])) AND public.has_blocked(workspace_id, author_id))) AND (EXISTS ( SELECT 1
   FROM public.community_posts p
  WHERE (p.id = community_comments.post_id)))));

alter policy community_members_select on public.community_members
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR (user_id = ( SELECT auth.uid() AS uid)) OR ((role = 'coach'::text) AND (removed_at IS NULL) AND (community_id = ANY ((SELECT public.my_viewable_communities())::uuid[])))));

alter policy community_notifications_select on public.community_notifications
  using (((recipient_id = ( SELECT auth.uid() AS uid)) AND (community_id = ANY ((SELECT public.my_viewable_communities())::uuid[])) AND ((actor_id IS NULL) OR (NOT ((actor_id = ANY ((SELECT public.my_blocked_people())::uuid[])) AND public.has_blocked(workspace_id, actor_id))))));

alter policy community_posts_delete on public.community_posts
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((author_id = ( SELECT auth.uid() AS uid)) AND (community_id = ANY ((SELECT public.my_viewable_communities())::uuid[])))));

alter policy community_posts_select on public.community_posts
  using (((community_id = ANY ((SELECT public.my_viewable_communities())::uuid[])) AND (NOT ((author_id = ANY ((SELECT public.my_blocked_people())::uuid[])) AND public.has_blocked(workspace_id, author_id)))));

alter policy community_reactions_delete on public.community_reactions
  using (((user_id = ( SELECT auth.uid() AS uid)) AND (community_id = ANY ((SELECT public.my_viewable_communities())::uuid[]))));

alter policy community_reactions_insert on public.community_reactions
  with check (((user_id = ( SELECT auth.uid() AS uid)) AND (community_id = ANY ((SELECT public.my_viewable_communities())::uuid[]))));

alter policy community_reactions_select on public.community_reactions
  using (((community_id = ANY ((SELECT public.my_viewable_communities())::uuid[])) AND (NOT ((user_id = ANY ((SELECT public.my_blocked_people())::uuid[])) AND public.has_blocked(workspace_id, user_id))) AND
CASE
    WHEN (comment_id IS NULL) THEN (EXISTS ( SELECT 1
       FROM public.community_posts p
      WHERE (p.id = community_reactions.post_id)))
    ELSE (EXISTS ( SELECT 1
       FROM public.community_comments c
      WHERE (c.id = community_reactions.comment_id)))
END));

alter policy community_reports_select on public.community_reports
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy conversation_reads_select on public.conversation_reads
  using ((conversation_id = ANY ((SELECT public.my_readable_conversations())::uuid[])));

alter policy conversations_select on public.conversations
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_workspaces())::uuid[])))));

alter policy corrective_exercise_muscles_delete on public.corrective_exercise_muscles
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy corrective_exercise_muscles_insert on public.corrective_exercise_muscles
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.corrective_exercises c
  WHERE ((c.id = corrective_exercise_muscles.corrective_id) AND (c.workspace_id = corrective_exercise_muscles.workspace_id))))));

alter policy corrective_exercise_muscles_select on public.corrective_exercise_muscles
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy corrective_exercises_delete on public.corrective_exercises
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy corrective_exercises_insert on public.corrective_exercises
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.exercises e
  WHERE ((e.id = corrective_exercises.exercise_id) AND ((e.workspace_id IS NULL) OR (e.workspace_id = corrective_exercises.workspace_id)))))));

alter policy corrective_exercises_select on public.corrective_exercises
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy corrective_exercises_update on public.corrective_exercises
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy custom_metrics_insert on public.custom_metrics
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy custom_metrics_select on public.custom_metrics
  using ((workspace_id = ANY ((SELECT public.my_workspaces())::uuid[])));

alter policy custom_metrics_update on public.custom_metrics
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy exercise_favorites_delete on public.exercise_favorites
  using (((coach_id = ( SELECT auth.uid() AS uid)) AND (SELECT public.is_coach_anywhere())));

alter policy exercise_favorites_insert on public.exercise_favorites
  with check (((coach_id = ( SELECT auth.uid() AS uid)) AND (SELECT public.is_coach_anywhere()) AND (EXISTS ( SELECT 1
   FROM public.exercises e
  WHERE ((e.id = exercise_favorites.exercise_id) AND ((e.source = 'builtin'::text) OR (e.workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))))))));

alter policy exercise_favorites_select on public.exercise_favorites
  using (((coach_id = ( SELECT auth.uid() AS uid)) AND (SELECT public.is_coach_anywhere())));

alter policy exercise_overrides_delete on public.exercise_overrides
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy exercise_overrides_insert on public.exercise_overrides
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.exercises e
  WHERE ((e.id = exercise_overrides.exercise_id) AND ((e.workspace_id IS NULL) OR (e.workspace_id = exercise_overrides.workspace_id)))))));

alter policy exercise_overrides_select on public.exercise_overrides
  using ((workspace_id = ANY ((SELECT public.my_workspaces())::uuid[])));

alter policy exercise_overrides_update on public.exercise_overrides
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy exercise_prefs_delete on public.exercise_prefs
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy exercise_prefs_insert on public.exercise_prefs
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.exercise_usable_in(exercise_id, workspace_id)));

alter policy exercise_prefs_select on public.exercise_prefs
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy exercise_prefs_update on public.exercise_prefs
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.exercise_usable_in(exercise_id, workspace_id)));

alter policy exercises_delete on public.exercises
  using (((source = 'custom'::text) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))));

alter policy exercises_insert on public.exercises
  with check (((source = 'custom'::text) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))));

alter policy exercises_select on public.exercises
  using (((source = 'builtin'::text) OR (workspace_id = ANY ((SELECT public.my_workspaces())::uuid[]))));

alter policy exercises_update on public.exercises
  using (((source = 'custom'::text) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))))
  with check (((source = 'custom'::text) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))));

alter policy form_pins_delete on public.form_pins
  using (((coach_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))));

alter policy form_pins_insert on public.form_pins
  with check (((coach_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
   FROM public.form_templates t
  WHERE ((t.id = form_pins.template_id) AND (t.workspace_id = form_pins.workspace_id))))));

alter policy form_pins_select on public.form_pins
  using (((coach_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))));

alter policy form_pins_update on public.form_pins
  using (((coach_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))))
  with check (((coach_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))));

alter policy form_templates_delete on public.form_templates
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy form_templates_insert on public.form_templates
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy form_templates_select on public.form_templates
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy form_templates_update on public.form_templates
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy live_sync_tombstones_select on public.live_sync_tombstones
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy log_blocks_select on public.log_blocks
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy log_exercises_select on public.log_exercises
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy log_sets_select on public.log_sets
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy meals_delete on public.meals
  using (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))));

alter policy meals_insert on public.meals
  with check (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))));

alter policy meals_select on public.meals
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy meals_update on public.meals
  using (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))))
  with check (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))));

alter policy messages_select on public.messages
  using ((conversation_id = ANY ((SELECT public.my_readable_conversations())::uuid[])));

alter policy metric_layouts_delete on public.metric_layouts
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy metric_layouts_insert on public.metric_layouts
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND ((client_id IS NULL) OR (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))))));

alter policy metric_layouts_select on public.metric_layouts
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy metric_layouts_update on public.metric_layouts
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND ((client_id IS NULL) OR (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))))));

alter policy nutrition_targets_insert on public.nutrition_targets
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy nutrition_targets_select on public.nutrition_targets
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy nutrition_targets_update on public.nutrition_targets
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id)))));

alter policy past_clients_select on public.past_clients
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy paused_clients_coach_read on public.paused_clients
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy personal_records_select on public.personal_records
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy profiles_select on public.profiles
  using ((id = ANY ((SELECT public.readable_people())::uuid[])));

alter policy program_assignments_select on public.program_assignments
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy program_workouts_delete on public.program_workouts
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy program_workouts_insert on public.program_workouts
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_library_workout_of(workout_id, workspace_id)));

alter policy program_workouts_select on public.program_workouts
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy program_workouts_update on public.program_workouts
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy programs_delete on public.programs
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy programs_insert on public.programs
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy programs_select on public.programs
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy programs_update on public.programs
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy sticker_awards_select on public.sticker_awards
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy workout_blocks_delete on public.workout_blocks
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy workout_blocks_insert on public.workout_blocks
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy workout_blocks_select on public.workout_blocks
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy workout_blocks_update on public.workout_blocks
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy workout_exercises_delete on public.workout_exercises
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy workout_exercises_insert on public.workout_exercises
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.exercise_usable_in(exercise_id, workspace_id)));

alter policy workout_exercises_select on public.workout_exercises
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy workout_exercises_update on public.workout_exercises
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.exercise_usable_in(exercise_id, workspace_id)));

alter policy workout_log_comments_delete on public.workout_log_comments
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (author_id = ( SELECT auth.uid() AS uid))));

alter policy workout_log_comments_insert on public.workout_log_comments
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (author_id = ( SELECT auth.uid() AS uid))));

alter policy workout_log_comments_select on public.workout_log_comments
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy workout_logs_select on public.workout_logs
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy workout_sets_delete on public.workout_sets
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy workout_sets_insert on public.workout_sets
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy workout_sets_select on public.workout_sets
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy workout_sets_update on public.workout_sets
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy workout_substitutes_delete on public.workout_substitutes
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy workout_substitutes_insert on public.workout_substitutes
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.exercise_usable_in(exercise_id, workspace_id)));

alter policy workout_substitutes_select on public.workout_substitutes
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy workout_substitutes_update on public.workout_substitutes
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.exercise_usable_in(exercise_id, workspace_id)));

alter policy workouts_delete on public.workouts
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy workouts_insert on public.workouts
  with check (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND ((client_id IS NULL) OR (((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(workspace_id, client_id))))));

alter policy workouts_select on public.workouts
  using (((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((client_id = ( SELECT auth.uid() AS uid)) AND (workspace_id = ANY ((SELECT public.my_client_workspaces())::uuid[])))));

alter policy workouts_update on public.workouts
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy workspace_billing_coach_read on public.workspace_billing
  using ((workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy workspace_members_select on public.workspace_members
  using (((user_id = ( SELECT auth.uid() AS uid)) OR (workspace_id = ANY ((SELECT public.my_coach_workspaces())::uuid[]))));

alter policy workspaces_select on public.workspaces
  using ((id = ANY ((SELECT public.my_workspaces())::uuid[])));

alter policy workspaces_update on public.workspaces
  using ((id = ANY ((SELECT public.my_coach_workspaces())::uuid[])))
  with check ((id = ANY ((SELECT public.my_coach_workspaces())::uuid[])));

alter policy avatars_select_visible on storage.objects
  using (((bucket_id = 'avatars'::text) AND (((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) OR (((storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) AND (((storage.foldername(name))[1])::uuid = ANY ((SELECT public.visible_people())::uuid[]))))));

alter policy client_documents_files_delete on storage.objects
  using (((bucket_id = 'client-documents'::text) AND (public.document_path_workspace(name) = ANY ((SELECT public.my_coach_workspaces())::uuid[]))));

alter policy client_documents_files_insert on storage.objects
  with check (((bucket_id = 'client-documents'::text) AND (public.document_path_workspace(name) = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((public.document_path_client(name) = ( SELECT auth.uid() AS uid)) AND (public.document_path_workspace(name) = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((public.document_path_workspace(name) = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(public.document_path_workspace(name), public.document_path_client(name))))));

alter policy client_documents_files_select on storage.objects
  using (((bucket_id = 'client-documents'::text) AND ((public.document_path_workspace(name) = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR (EXISTS ( SELECT 1
   FROM public.client_documents d
  WHERE ((d.storage_path = objects.name) AND (d.client_id = ( SELECT auth.uid() AS uid))))))));

alter policy community_images_delete on storage.objects
  using (((bucket_id = 'community-images'::text) AND ((split_part(name, '/'::text, 2) = (( SELECT auth.uid() AS uid))::text) OR
CASE
    WHEN (split_part(name, '/'::text, 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'::text) THEN ((split_part(name, '/'::text, 1))::uuid = ANY ((SELECT public.my_coach_workspaces())::uuid[]))
    ELSE false
END)));

alter policy exercise_images_custom_delete on storage.objects
  using (((bucket_id = 'exercise-images'::text) AND
CASE
    WHEN (name ~ '^custom/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$'::text) THEN ((split_part(name, '/'::text, 2))::uuid = ANY ((SELECT public.my_coach_workspaces())::uuid[]))
    ELSE false
END));

alter policy exercise_images_custom_insert on storage.objects
  with check (((bucket_id = 'exercise-images'::text) AND
CASE
    WHEN (name ~ '^custom/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$'::text) THEN (((split_part(name, '/'::text, 2))::uuid = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (EXISTS ( SELECT 1
       FROM public.exercises e
      WHERE ((e.id = (split_part(objects.name, '/'::text, 3))::uuid) AND (e.source = 'custom'::text) AND (e.workspace_id = (split_part(objects.name, '/'::text, 2))::uuid)))))
    ELSE false
END));

alter policy exercise_images_custom_select on storage.objects
  using (((bucket_id = 'exercise-images'::text) AND
CASE
    WHEN (name ~ '^custom/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$'::text) THEN ((split_part(name, '/'::text, 2))::uuid = ANY ((SELECT public.my_coach_workspaces())::uuid[]))
    ELSE false
END));

alter policy scan_attachments_delete on storage.objects
  using (((bucket_id = 'scan-attachments'::text) AND (public.scan_path_workspace(name) = ANY ((SELECT public.my_coach_workspaces())::uuid[]))));

alter policy scan_attachments_insert on storage.objects
  with check (((bucket_id = 'scan-attachments'::text) AND (public.scan_path_workspace(name) = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((public.scan_path_client(name) = ( SELECT auth.uid() AS uid)) AND (public.scan_path_workspace(name) = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((public.scan_path_workspace(name) = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(public.scan_path_workspace(name), public.scan_path_client(name))))));

alter policy scan_attachments_select on storage.objects
  using (((bucket_id = 'scan-attachments'::text) AND ((public.scan_path_workspace(name) = ANY ((SELECT public.my_coach_workspaces())::uuid[])) OR ((public.scan_path_client(name) = ( SELECT auth.uid() AS uid)) AND (((public.scan_path_client(name) = ( SELECT auth.uid() AS uid)) AND (public.scan_path_workspace(name) = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((public.scan_path_workspace(name) = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(public.scan_path_workspace(name), public.scan_path_client(name))))))));

alter policy scan_attachments_update on storage.objects
  using (((bucket_id = 'scan-attachments'::text) AND (public.scan_path_workspace(name) = ANY ((SELECT public.my_coach_workspaces())::uuid[]))))
  with check (((bucket_id = 'scan-attachments'::text) AND (public.scan_path_workspace(name) = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND (((public.scan_path_client(name) = ( SELECT auth.uid() AS uid)) AND (public.scan_path_workspace(name) = ANY ((SELECT public.my_client_workspaces())::uuid[]))) OR ((public.scan_path_workspace(name) = ANY ((SELECT public.my_coach_workspaces())::uuid[])) AND public.is_client_in(public.scan_path_workspace(name), public.scan_path_client(name))))));
