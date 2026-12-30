-- AMRAP, part 2 of 3 (plan: ~/sovafit-ops/plans/amrap.md, PR 3): the app level a client's phone reports. Additive: a
-- nullable column, a check and a column grant; no row rewritten. Part 3 (20261229400200_amrap.sql) reads it in
-- private.client_needs_update. Each file runs in its own transaction (supabase db push), so this one holds the profiles
-- lock only for itself: an account delete (profiles, then its workouts) can make it wait, never deadlock.

-- A lock limit: a migration that waits on a busy table must fail fast, not hold every save behind it. The check fails
-- the file if the runner ever stops keeping a "set local" for the whole file.
set local lock_timeout = '5s';
do $$ begin
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%); refusing to run without it', current_setting('lock_timeout');
  end if;
  lock table public.profiles in access exclusive mode;
end $$;

-- 1 = knows AMRAP. Null: never reported (an older build, or no phone). Written by the client on their own row
-- (profiles_update_own); no select grant: nobody reads it directly.
alter table public.profiles
  add column workout_level smallint,
  add constraint profiles_workout_level_range check (workout_level between 0 and 100);
grant update (workout_level) on public.profiles to authenticated;
