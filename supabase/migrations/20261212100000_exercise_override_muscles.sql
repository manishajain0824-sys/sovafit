-- Planner muscle editing (owner decision 11 Dec: an edit applies to the whole workspace). A coach cannot edit a built-in
-- exercise, so the muscles they assign go on the workspace's override row; readers use the override before the built-in
-- value (null = not overridden). Custom exercises are edited on `exercises` itself and never need this.
-- Deploy this migration BEFORE the web change that reads and writes the columns.

alter table public.exercise_overrides
  add column primary_muscles text[],
  add column secondary_muscles text[];

-- Both set (the coach's whole answer) or both null (the built-in tags apply); names are the library's (free-exercise-db).
alter table public.exercise_overrides
  add constraint exercise_overrides_muscles_pair check ((primary_muscles is null) = (secondary_muscles is null)),
  add constraint exercise_overrides_muscles_names check (
    coalesce(primary_muscles, '{}') <@ array['abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'chest', 'forearms',
      'glutes', 'hamstrings', 'lats', 'lower back', 'middle back', 'neck', 'quadriceps', 'shoulders', 'traps', 'triceps']::text[]
    and coalesce(secondary_muscles, '{}') <@ array['abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'chest', 'forearms',
      'glutes', 'hamstrings', 'lats', 'lower back', 'middle back', 'neck', 'quadriceps', 'shoulders', 'traps', 'triceps']::text[]),
  add constraint exercise_overrides_muscles_size check (
    coalesce(cardinality(primary_muscles), 0) <= 17 and coalesce(cardinality(secondary_muscles), 0) <= 17);

-- Same policies as the other override columns (is_coach_of on insert/update/delete, members read, restrictive two-step).
grant insert (primary_muscles, secondary_muscles) on public.exercise_overrides to authenticated;
grant update (primary_muscles, secondary_muscles) on public.exercise_overrides to authenticated;

comment on column public.exercise_overrides.primary_muscles is
  'The coach''s own primary muscles for this exercise, workspace-wide (library names); null = use the exercise''s own.';
comment on column public.exercise_overrides.secondary_muscles is
  'The coach''s own secondary muscles (set together with primary_muscles).';
