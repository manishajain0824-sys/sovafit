-- Clients can no longer list the other clients of their coach (security audit H1).
--
-- Before: profiles, the avatars bucket and community_members were readable by anyone who shared a workspace, so a
-- client could read the name, bio, time zone and photo of every other client, posted or not.
--
-- Now a client reads:
--   * their own profile (every column);
--   * the coaches (owner and staff) of their workspaces (every column, as before: the Coach tab shows the bio);
--   * for other clients, only a display name and photo, and only for people they can already see in the community:
--     authors of posts and comments they can see, people who reacted there, people who triggered one of
--     their notifications, and people they blocked (for the unblock list). That goes through the community_profiles
--     view below, never through profiles itself, so bio and time zone stay hidden.
-- Coaches are unchanged: they read every profile in a workspace they coach.

-- ---------------------------------------------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------------------------------------------

-- Full profile access: myself, anyone in a workspace I coach, or a coach (owner/staff) of a workspace I belong to.
create function public.can_read_profile(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_user = (select auth.uid())
    or exists (
      select 1
      from public.workspace_members me
      join public.workspace_members them on them.workspace_id = me.workspace_id
      where me.user_id = (select auth.uid()) and them.user_id = p_user
        and (me.role in ('owner', 'staff') or them.role in ('owner', 'staff'))
    );
$$;

-- True when p_user shows up in community content the caller can see. Deliberately NOT a definer: every lookup runs
-- under the caller's own RLS, so community removals, blocks and the other-workspace rules all apply.
create function public.is_visible_in_community(p_user uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.community_posts where author_id = p_user)
    or exists (select 1 from public.community_comments where author_id = p_user)
    or exists (select 1 from public.community_reactions where user_id = p_user)
    or exists (select 1 from public.community_notifications where actor_id = p_user)
    or exists (select 1 from public.community_blocks where blocked_id = p_user);
$$;

-- Display name and photo access (the community view and the avatars bucket).
create function public.can_see_person(p_user uuid) returns boolean
language sql stable set search_path = '' as $$
  select public.can_read_profile(p_user) or public.is_visible_in_community(p_user);
$$;

revoke execute on function public.can_read_profile(uuid), public.is_visible_in_community(uuid),
  public.can_see_person(uuid) from public, anon;
grant execute on function public.can_read_profile(uuid), public.is_visible_in_community(uuid),
  public.can_see_person(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------------------------------------------

drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (public.can_read_profile(id));

-- Name and photo of people visible in the community. Owned by postgres and not security_invoker, so it reads past the
-- profiles policy above; the WHERE clause is the access check (can_see_person runs as the caller). security_barrier
-- keeps caller-supplied filters from running before that check. Read-only: a simple view is auto-updatable, and an
-- update through it would bypass profiles RLS, so only SELECT is granted.
create view public.community_profiles with (security_barrier = true) as
  select p.id, p.first_name, p.last_name, p.avatar_path
  from public.profiles p
  where public.can_see_person(p.id);

comment on view public.community_profiles is
  'Display name and photo of people the caller can see in the community (and their own coaches). Read-only.';

revoke all on public.community_profiles from public, anon, authenticated, service_role;
grant select on public.community_profiles to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------
-- Avatars bucket: own folder, or a person whose name the caller may see.
-- ---------------------------------------------------------------------------------------------------------------

drop policy avatars_select_workspace on storage.objects;
create policy avatars_select_visible on storage.objects for select to authenticated
  using (
    bucket_id = 'avatars'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (
        (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and public.can_see_person(((storage.foldername(name))[1])::uuid)
      )
    )
  );

-- ---------------------------------------------------------------------------------------------------------------
-- community_members: the coach sees everyone (and who was removed); a member sees their own row and the coaches
-- (the app shows a Coach label). The member count comes from community_member_count() instead of the rows.
-- ---------------------------------------------------------------------------------------------------------------

drop policy community_members_select on public.community_members;
create policy community_members_select on public.community_members for select to authenticated
  using (
    public.is_coach_of(workspace_id)
    or user_id = (select auth.uid())
    or (role = 'coach' and removed_at is null and public.can_view_community(community_id))
  );

-- Active members of a community I can see (coaches included); null when I can't see it.
create function public.community_member_count(p_community_id uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when public.can_view_community(p_community_id) then (
    select count(*)::int from public.community_members m
    where m.community_id = p_community_id and m.removed_at is null
  ) end;
$$;

revoke execute on function public.community_member_count(uuid) from public, anon;
grant execute on function public.community_member_count(uuid) to authenticated;
