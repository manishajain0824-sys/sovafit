-- Android's own update gate (Android parity wave 1). Until now the Android app compared its versionCode with the iOS
-- numbers and its "Update" button opened the TestFlight link. Three nullable columns, read only by Android:
--   android_min_build    builds below this see the "update the app" screen (null or 0 = nobody is blocked);
--   android_latest_build the newest Play build (null = no gate);
--   android_update_url   where its "Update in Google Play" button goes (null = the Play Store listing, set in the app).
-- Additive only: no default row change for iOS, no RLS or grant change (the existing select policy and grants cover
-- new columns). Safe in either deploy order: the app treats a missing column (query error) as "no gate".

alter table public.app_config
  add column android_min_build int check (android_min_build >= 0),
  add column android_latest_build int check (android_latest_build >= 0),
  add column android_update_url text;
