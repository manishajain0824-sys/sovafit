-- Cardio and library fields, part 1 of 3: four tracking types only newer builds know (owner, 2 Dec 2026: "Why do we
-- have sets in treadmill?", "Should we add incline for treadmill?", and the library audit that followed).
--
-- cardio           one session of time and distance (outdoor cycling, skating, jump rope)
-- cardio_incline   time, distance and incline % (treadmills)
-- cardio_level     time, distance and the machine's level / resistance / damper (bikes, elliptical, rower, stairs)
-- weight_distance  a load moved over a distance: "60 lb × 40 m" (sled push and drag, yoke walk, carries)
--
-- They are only ever stored in exercises.tracking_type_v2 (next migration), and as the trackingType a newer app writes
-- inside a log's substitute options or swap snapshot (jsonb, which save_workout_log checks against this enum).
-- exercises.tracking_type keeps its five kinds (exercises_library_tracking_type is unchanged), and workout_exercises,
-- log_exercises and exercise_prefs never store them: save_workout and save_workout_log keep only the picks they list
-- by name, so a V2 type sent there is stored as "the library kind" (null), as any unknown pick is today.
--
-- Adding an enum value must be committed before a row can use it, so the column that uses them is in the next file.
-- Purely additive: nothing reads or writes a new value until the next migrations and a newer app.
alter type public.tracking_type add value if not exists 'cardio';
alter type public.tracking_type add value if not exists 'cardio_incline';
alter type public.tracking_type add value if not exists 'cardio_level';
alter type public.tracking_type add value if not exists 'weight_distance';
