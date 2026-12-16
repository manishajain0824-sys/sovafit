-- Sex, optional (owner, 8 Dec 2026): Female / Male / Prefer not to say, set in Profile next to the date of birth. Used
-- only to show the one matching "Typical for your age" line on Metrics (resting heart rate, VO2 max, body fat); with
-- none set, or "Prefer not to say", both lines show.
--
-- 1. profiles.sex: null (not answered), 'female', 'male' or 'prefer_not_to_say'.
-- 2. Read exactly like date_of_birth: not in profiles' column SELECT grant (20261208400000_date_of_birth.sql grants
--    SELECT per column), only through public.profile_sexes(): the person, and their coaches (two-step done, workspace
--    not locked). Not a client reading their coach's profile, not anyone else.
-- 3. Written by the person on their own row (profiles_update_own; update grant on the column).
-- 4. Removed with the account: profiles rows cascade from auth.users. Never sent to analytics.

set lock_timeout = '5s';

alter table public.profiles add column sex text
  constraint profiles_sex_check check (sex in ('female', 'male', 'prefer_not_to_say'));

comment on column public.profiles.sex is
  'Optional: female, male or prefer_not_to_say. Read through public.profile_sexes(): the person and their coaches only. Never in analytics.';

-- The sex the caller may read, of the people asked for: the same people as public.birth_dates().
create function public.profile_sexes(p_people uuid[])
returns table (person_id uuid, sex text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.sex
  from public.profiles p
  where p.id = any (p_people)
    and (
      p.id = (select auth.uid())
      or (
        (select private.coach_secure_session())
        and p.id = any ((select public.readable_people())::uuid[])
        and exists (
          select 1
          from public.workspace_members me
          join public.workspace_members them on them.workspace_id = me.workspace_id
          where me.user_id = (select auth.uid())
            and me.role in ('owner', 'staff')
            and them.user_id = p.id
            and them.role = 'client'
            and me.workspace_id <> all ((select public.my_locked_workspaces())::uuid[])
        )
      )
    );
$$;
revoke execute on function public.profile_sexes(uuid[]) from public, anon;
grant execute on function public.profile_sexes(uuid[]) to authenticated;

grant update (sex) on public.profiles to authenticated;
