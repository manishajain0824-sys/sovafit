-- Age gate and date of birth (owner-approved design, 8 Dec 2026). Sovafit is for adults 18 and over.
--
-- 1. profiles.date_of_birth (date, nullable: existing accounts have none until they add it). A trigger refuses a date
--    that makes the person under 18 (one day of grace for time zones ahead of UTC) or before 1900, whoever writes it:
--    the apps, the accept-invite Edge Function and the coach sign-up (both service role) all go through it.
-- 2. Who can read it: the person, and the coaches of a client (the same coaches readable_people() already lets read
--    the client's profile: two-step done, workspace not locked). NOT the other people readable_people() covers, such as
--    a client reading their coach's profile, so the column is left out of profiles' SELECT grant and read only through
--    public.birth_dates(). profiles' SELECT is now granted per column: a new profiles column needs its own
--    `grant select (col)` (tests/date_of_birth.test.sql fails until it has one).
-- 3. Who can write it: the person, through the existing profiles_update_own policy (update grant on the column).
-- 4. Removed with the account: profiles rows cascade from auth.users (20261103000100_core.sql).
-- Never sent to analytics.

set lock_timeout = '5s';

alter table public.profiles add column date_of_birth date;

comment on column public.profiles.date_of_birth is
  'Date of birth (18 or over). Read through public.birth_dates(): the person and their coaches only. Never in analytics.';

-- 1 ---------------------------------------------------------------------------------------------------------------

create function private.check_date_of_birth() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.date_of_birth is not null then
    if new.date_of_birth < date '1900-01-01' or new.date_of_birth > current_date then
      raise exception 'Enter a real date of birth.' using errcode = '23514', hint = 'dob_invalid';
    end if;
    -- current_date is UTC: one day of grace so an 18th birthday already begun in the person's time zone counts.
    if new.date_of_birth > ((current_date + 1) - interval '18 years')::date then
      raise exception 'Sovafit is for adults 18 and over.' using errcode = '23514', hint = 'under_18';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function private.check_date_of_birth() from public, anon, authenticated;

create trigger profiles_check_date_of_birth
  before insert or update of date_of_birth on public.profiles
  for each row execute function private.check_date_of_birth();

-- 2 ---------------------------------------------------------------------------------------------------------------

-- Every column but date_of_birth stays readable under profiles_select, exactly as before.
revoke select on public.profiles from authenticated;
do $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name <> 'date_of_birth';
  execute format('grant select (%s) on public.profiles to authenticated', v_cols);
end;
$$;

-- The dates of birth the caller may read, of the people asked for: their own, and those of their clients (coach,
-- two-step done, workspace not locked: the coach side of readable_people()). Anyone else is left out, never an error.
create function public.birth_dates(p_people uuid[])
returns table (person_id uuid, date_of_birth date)
language sql stable security definer set search_path = '' as $$
  select p.id, p.date_of_birth
  from public.profiles p
  where p.id = any (p_people)
    and (
      p.id = (select auth.uid())
      or (
        -- Two-step done (as for every coach read), and the same people readable_people() lets the coach read.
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
revoke execute on function public.birth_dates(uuid[]) from public, anon;
grant execute on function public.birth_dates(uuid[]) to authenticated;

-- 3 ---------------------------------------------------------------------------------------------------------------

grant update (date_of_birth) on public.profiles to authenticated;
