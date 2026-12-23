begin;
select plan(20);

-- Every `day_targets` shape the New meal plan page can send (apps/web/src/lib/meal-plan-week.ts, dayTargetsForSave), run against
-- the real save_meal_plan. The same literals are checked in apps/web/src/lib/meal-plan-shapes.test.ts (the page side), so the
-- page and the database cannot drift apart again (review 1: Linear used to carry high_days and extra, which the database refuses).
select tests.create_user('shape-coach-a@t.local', 'Coach A') as coach_a \gset
select tests.create_user('shape-coach-b@t.local', 'Coach B') as coach_b \gset
select tests.create_workspace('Shape A', :'coach_a') as ws_a \gset
select tests.create_workspace('Shape B', :'coach_b') as ws_b \gset
select jsonb_agg(jsonb_build_object('week', 1, 'day', d, 'slot', 'Lunch', 'position', 0, 'kind', 'quick',
  'name', 'Soup', 'kcal', 400, 'protein', 20, 'carbs', 40, 'fat', 10)) as items from generate_series(1, 7) d \gset

create temp table shape (n serial, label text, dt jsonb, sent boolean, accepted boolean);
insert into shape (label, dt, sent, accepted) values
  -- Accepted: what the page sends
  ('template, Zigzag, defaults, Daily calories 2,000', '{"pattern":"zigzag","high_days":[6,7],"extra":{"protein":25,"carbs":50,"fat":10},"daily_kcal":2000}', true, true),
  ('template, Zigzag, Daily calories empty', '{"pattern":"zigzag","high_days":[6,7],"extra":{"protein":25,"carbs":50,"fat":10},"daily_kcal":null}', true, true),
  ('template, Zigzag, 3 higher days', '{"pattern":"zigzag","high_days":[1,3,5],"extra":{"protein":25,"carbs":50,"fat":10},"daily_kcal":2000}', true, true),
  ('template, Linear (pattern and daily_kcal only)', '{"pattern":"linear","daily_kcal":2000}', true, true),
  ('template, Linear, Daily calories empty', '{"pattern":"linear","daily_kcal":null}', true, true),
  ('template, Zigzag off under 1,200 saves Linear', '{"pattern":"linear","daily_kcal":1100}', true, true),
  ('one client, Zigzag, no daily_kcal', '{"pattern":"zigzag","high_days":[6,7],"extra":{"protein":0,"carbs":60,"fat":10},"daily_kcal":null}', true, true),
  ('one client, changed to Linear', '{"pattern":"linear","daily_kcal":null}', true, true),
  ('one client, her extra has a decimal (12.5 g)', '{"pattern":"zigzag","high_days":[6,7],"extra":{"protein":12.5,"carbs":60,"fat":10},"daily_kcal":null}', true, true),
  ('2 or more clients, or her own plan: {}', '{}', true, true),
  ('name only edit or below the minimum: key left out', null, false, true),
  -- Refused: what the page no longer sends (and its own check refuses too)
  ('Linear with high_days: []', '{"pattern":"linear","high_days":[],"daily_kcal":2000}', true, false),
  ('Linear with extra 0 / 0 / 0', '{"pattern":"linear","extra":{"protein":0,"carbs":0,"fat":0},"daily_kcal":2000}', true, false),
  ('the old Zigzag off shape: Linear with high_days and extra', '{"pattern":"linear","high_days":[],"extra":{"protein":0,"carbs":0,"fat":0},"daily_kcal":1100}', true, false),
  ('Daily calories over 10,000', '{"pattern":"zigzag","high_days":[6,7],"extra":{"protein":25,"carbs":50,"fat":10},"daily_kcal":10001}', true, false),
  ('Zigzag with 4 higher days', '{"pattern":"zigzag","high_days":[1,2,3,4],"extra":{"protein":25,"carbs":50,"fat":10},"daily_kcal":null}', true, false);

-- The temp table is read after act_as switches to `authenticated`, which owns nothing here: grant it (as live_sync.test.sql does).
grant select on shape to authenticated;
select tests.act_as(:'coach_a');

select lives_ok(
  format('select public.save_meal_plan(%L::jsonb)',
    jsonb_build_object('workspace_id', :'ws_a', 'name', 'Shape ' || n, 'cycle_weeks', 1, 'items', :'items'::jsonb)
    || case when sent then jsonb_build_object('day_targets', dt) else '{}'::jsonb end),
  'accepted: ' || label)
from shape where accepted order by n;

select throws_ok(
  format('select public.save_meal_plan(%L::jsonb)',
    jsonb_build_object('workspace_id', :'ws_a', 'name', 'Shape ' || n, 'cycle_weeks', 1, 'items', :'items'::jsonb,
      'day_targets', dt)),
  '22023', null, 'refused: ' || label)
from shape where not accepted order by n;

-- What is stored for the shapes that matter
select ok(not (select t.targets ? 'high_days' or t.targets ? 'extra' from public.meal_plans p
  join public.meal_plan_version_day_targets t on t.version_id = p.current_version_id where p.name = 'Shape 4'),
  'a Linear template is stored with no high_days or extra');
select is((select t.targets -> 'extra' ->> 'protein' from public.meal_plans p
  join public.meal_plan_version_day_targets t on t.version_id = p.current_version_id where p.name = 'Shape 9'), '12.5',
  'a decimal extra is stored as typed');
select is((select count(*)::int from public.meal_plans p
  join public.meal_plan_version_day_targets t on t.version_id = p.current_version_id where p.name in ('Shape 10', 'Shape 11')), 0,
  '{} and a left out key store nothing for a new plan');

-- Cross-workspace: coach B cannot save choices into workspace A
reset role;
select tests.act_as(:'coach_b');
select throws_ok(format('select public.save_meal_plan(%L::jsonb)',
  jsonb_build_object('workspace_id', :'ws_a', 'name', 'x', 'cycle_weeks', 1, 'items', :'items'::jsonb, 'day_targets', '{"pattern":"linear","daily_kcal":2000}'::jsonb)),
  '42501', null, 'another workspace cannot save day targets here');
reset role;

select * from finish();
rollback;
