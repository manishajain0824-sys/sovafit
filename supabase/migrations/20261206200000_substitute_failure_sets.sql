-- Substitutes accept a normal "to failure" set (2026-12-06).
--
-- Incident: a coach's program workout edit could not be saved ("This workout can't be saved as it is…"); every
-- attempt hit workout_substitutes_sets_check. valid_substitute_set (20261106002100_substitutes) still had the
-- pre-F-sets rule "only a drop can be to failure". 20261110001000_failure_sets moved workout_sets and log_sets to
-- "any set but a warm-up", and the shared schema (checkSets) only forbids a warm-up to failure, so the builder lets a
-- coach mark a substitute's normal set F and the database refused it.
--
-- Fix: the same function, with the to-failure rule now "not on a warm-up", as for workout_sets
-- (workout_sets_failure_not_warmup). Every other rule is unchanged. The check constraint calls the function, so no
-- table change; existing rows were all valid under the stricter rule. The log side (save_workout_log's
-- substituteOptions shape check) never had the drop-only rule.

set lock_timeout = '5s';

create or replace function public.valid_substitute_set(v jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(v) is distinct from 'object' then return false; end if;
  if jsonb_typeof(v -> 'id') is distinct from 'string'
     or not public.uuid_text_ok(v ->> 'id') then
    return false;
  end if;
  if coalesce(v ->> 'setType', '') not in ('normal', 'warmup', 'drop') then return false; end if;
  if not (public.json_number_ok(v -> 'targetRepsMin', 1, 1000, true)
      and public.json_number_ok(v -> 'targetRepsMax', 1, 1000, true)
      and public.json_number_ok(v -> 'targetWeightKg', 0, 1000, false)
      and public.json_number_ok(v -> 'targetDurationS', 1, 86400, true)
      and public.json_number_ok(v -> 'targetDistanceM', 0, 1000000, false, true)) then
    return false;
  end if;
  if jsonb_typeof(v -> 'toFailure') is distinct from 'boolean' then return false; end if;
  if jsonb_typeof(v -> 'restSeconds') is distinct from 'number'
     or not public.json_number_ok(v -> 'restSeconds', 0, 3600, true) then
    return false;
  end if;
  if not (v -> 'note' is null or v -> 'note' = 'null'::jsonb
      or (jsonb_typeof(v -> 'note') = 'string' and char_length(v ->> 'note') <= 500)) then
    return false;
  end if;
  if jsonb_typeof(v -> 'targetRepsMin') = 'number' and jsonb_typeof(v -> 'targetRepsMax') = 'number'
     and (v ->> 'targetRepsMin')::numeric > (v ->> 'targetRepsMax')::numeric then
    return false;
  end if;
  -- Any set but a warm-up can be to failure (as for workout_sets; was: only a drop).
  if (v -> 'toFailure')::boolean and v ->> 'setType' = 'warmup' then return false; end if;
  -- A drop has no rest timer (as for workout_sets).
  if v ->> 'setType' = 'drop' and (v ->> 'restSeconds')::numeric <> 0 then return false; end if;
  return true;
end;
$$;

revoke execute on function public.valid_substitute_set(jsonb) from public, anon;
grant execute on function public.valid_substitute_set(jsonb) to authenticated, service_role;
