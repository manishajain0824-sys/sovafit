-- Privacy policy: how long the coach sign-up records are kept (docs/runbooks/coach-signup.md, "What is kept").
-- Daily pg_cron job `privacy-retention`, running whether billing is on or off:
--   trial_claims   the normalised email that stops a second free trial: deleted 3 years after the claim;
--   coach_signups  unfinished (abandoned, expired codes and the decoys): deleted 7 days after they started;
--                  finished: deleted 3 years after completion (deleting the account still removes them at once).
-- Before this, unfinished sign-ups were only cleared by billing-expire-trials, which does nothing while billing is off,
-- and trial claims were kept with no end.

create schema if not exists private;

-- Runs from pg_cron as the migration owner. Returns how many rows of each kind it deleted.
create function private.privacy_retention()
returns table (trial_claims integer, unfinished_signups integer, finished_signups integer)
language plpgsql security definer set search_path = '' as $$
declare
  v_claims integer;
  v_unfinished integer;
  v_finished integer;
begin
  delete from public.trial_claims c where c.claimed_at < now() - interval '3 years';
  get diagnostics v_claims = row_count;
  delete from public.coach_signups s where s.completed_at is null and s.created_at < now() - interval '7 days';
  get diagnostics v_unfinished = row_count;
  delete from public.coach_signups s where s.completed_at is not null and s.completed_at < now() - interval '3 years';
  get diagnostics v_finished = row_count;
  return query select v_claims, v_unfinished, v_finished;
end;
$$;
revoke execute on function private.privacy_retention() from public, anon, authenticated, service_role;

-- Re-running this migration must not duplicate the job.
select cron.unschedule(jobid) from cron.job where jobname = 'privacy-retention';
select cron.schedule('privacy-retention', '15 3 * * *', 'select private.privacy_retention()');
