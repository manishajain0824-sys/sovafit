-- Drop the one-off meal-type reset function (created and run in 20261223500000). It has run; it is security definer and
-- granted to nobody, so keeping it only leaves a callable-by-owner function that sets every stored meal type to null.
-- Its pgTAP checks are removed in the same PR. Deploy: any time after 20261223500000 and before #740 ships (a later call
-- by anyone with the owner role would wipe the stored types the new app writes).
set lock_timeout = '5s';
drop function if exists private.meal_type_reset_backfill();
reset lock_timeout;
