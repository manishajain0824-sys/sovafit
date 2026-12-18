-- I1 extends coach_notifications checks without dropping kinds other features added (E3 extra_workout_day, N4
-- meal_plan_swapped, earlier ones). The kinds are asserted by name in both checks.
begin;
select plan(19 + 6 + 1);

select is((select count(*)::int from pg_constraint where conrelid = 'public.coach_notifications'::regclass
  and conname in ('coach_notifications_kind_check', 'coach_notifications_one_source')), 2, 'both checks exist');

select ok(pg_get_constraintdef((select oid from pg_constraint where conrelid = 'public.coach_notifications'::regclass
  and conname = 'coach_notifications_kind_check')) like '%' || k || '%', 'kind check keeps ' || k)
from unnest(array['metric_logged', 'metric_changed', 'hand_back_request', 'nutrition_goal_changed', 'workout_swapped',
  'meal_plan_swapped', 'extra_workout_day', 'insight', 'weekly_draft']) k;

select ok(pg_get_constraintdef((select oid from pg_constraint where conrelid = 'public.coach_notifications'::regclass
  and conname = 'coach_notifications_one_source')) like '%' || k || '%', 'one-source check keeps ' || k)
from unnest(array['metric_logged', 'metric_changed', 'hand_back_request', 'nutrition_goal_changed', 'workout_swapped',
  'meal_plan_swapped', 'extra_workout_day', 'insight', 'weekly_draft']) k;

select ok(pg_get_constraintdef((select oid from pg_constraint where conrelid = 'public.automation_settings'::regclass
  and conname = 'automation_settings_key_check')) like '%' || k || '%', 'automation key check keeps ' || k)
from unnest(array['checkin_reminder', 'missed_session', 'quiet_week', 'rescan', 'extra_workout_day', 'training_day']) k;

select ok(private.automation_defaults('extra_workout_day') is not null and private.automation_defaults('rescan') is not null
  and private.automation_defaults('training_day') is not null, 'automation defaults keep E3 and I1 keys');

select * from finish();
rollback;
