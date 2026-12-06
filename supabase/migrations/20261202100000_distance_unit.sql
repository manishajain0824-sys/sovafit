-- Distance unit as its own choice, separate from the weight unit. Additive only.
--
-- Until now distance followed profiles.units (kg -> km, lb -> mi), so someone lifting in pounds was shown miles. Many
-- lifters (India: pound plates, kilometre runs) want lb and km together. profiles.distance_unit holds the explicit
-- choice ('km' or 'mi'); null means "never chosen", and the apps work it out as before (the phone from its region
-- first, then from the weight unit: packages/shared/src/units/units.ts resolveDistanceUnit).
--
-- Backward compatible: nullable, no default, no backfill, so no one's display changes because of this migration, and
-- old app builds and OTA bundles (which never read or write the column) keep working unchanged. Distances stay stored
-- in metres; this is display only. Profiles are already readable/updatable only by their owner (RLS unchanged); the
-- owner gets the same column grant as units.

alter table public.profiles
  add column distance_unit text check (distance_unit in ('km', 'mi'));

comment on column public.profiles.distance_unit is
  'Display unit for distances: km or mi. Null = not chosen; apps derive it (region, then units). Values stay metres.';

grant update (distance_unit) on public.profiles to authenticated;
