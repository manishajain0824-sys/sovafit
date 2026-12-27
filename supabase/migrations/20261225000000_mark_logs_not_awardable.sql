-- One-time history imports (scripts/import-hevy-history.ts) save finished logs that must get NO sticker. award_catchup
-- (every 15 minutes) awards every completed log without an award, so an imported log has to be marked as already tried
-- the most it is: award_catchup_attempts.attempts = 8 (its limit). Nothing else about awards changes, and no award row
-- is written: award_inputs still counts these logs as history, so the client's later personal bests are real.
--
-- Only the service role (the import script) may call it. Deploys before or after the app: nothing reads it but the script.
create function public.mark_logs_not_awardable(p_log_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  insert into public.award_catchup_attempts as cur (log_id, attempts)
  select l.id, 8 from public.workout_logs l where l.id = any (p_log_ids)
  on conflict (log_id) do update set attempts = greatest(cur.attempts, 8), last_attempt_at = now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

comment on function public.mark_logs_not_awardable(uuid[]) is
  'Stops award_catchup from awarding these logs (history imports). Writes no award.';

revoke execute on function public.mark_logs_not_awardable(uuid[]) from public, anon, authenticated;
grant execute on function public.mark_logs_not_awardable(uuid[]) to service_role;
