-- AMRAP, part 1 of 3 (plan: ~/sovafit-ops/plans/amrap.md, PR 3): the switch for the AMRAP screens. Additive: one new
-- column with a constant default (no row rewritten). Parts 2 (20261229400100_amrap_level.sql) and 3
-- (20261229400200_amrap.sql) follow; each file runs in its own transaction (supabase db push), so this one holds the
-- app_config lock only for itself and never while waiting on a workout table.

-- A lock limit: a migration that waits on a busy table must fail fast, not hold every save behind it. app_config is
-- read on its own (and first, by coach_save_workout_log), and this file locks nothing else, so it can only wait, not
-- deadlock. The check fails the file if the runner ever stops keeping a "set local" for the whole file.
set local lock_timeout = '5s';
do $$ begin
  if current_setting('lock_timeout') <> '5s' then
    raise exception 'lock_timeout is not in force (%); refusing to run without it', current_setting('lock_timeout');
  end if;
  lock table public.app_config in access exclusive mode;
end $$;

-- Off until the owner turns it on; the screens read it. app_config's table-level select covers it.
alter table public.app_config add column amrap_enabled boolean not null default false;
