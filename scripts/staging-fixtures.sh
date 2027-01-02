#!/usr/bin/env bash
# Tops up the STAGING test fixtures (scripts/staging-fixtures.sql), then checks they are all there.
# Staging only: refuses every project but the staging one, and production by name.
#
#   STAGING_SUPABASE_ACCESS_TOKEN=$(security find-generic-password -s sovafit-staging-access-token -w) \
#     bash scripts/staging-fixtures.sh
#
# STAGING_SUPABASE_PROJECT_REF is optional locally (defaults to the staging ref); CI passes the secret.
# Exit 1 when the SQL fails or any guaranteed fixture is missing afterwards. See docs/runbooks/environments.md.
set -euo pipefail

STAGING_REF=ebyatnchismchxdlgjnl
PRODUCTION_REF=vfjnnofocxbpnhwpvkva
REF=${STAGING_SUPABASE_PROJECT_REF:-$STAGING_REF}
TOKEN=${STAGING_SUPABASE_ACCESS_TOKEN:-}
API=${SUPABASE_MANAGEMENT_API:-https://api.supabase.com}

fail() { echo "staging-fixtures: $1" >&2; exit 1; }
bash "$(dirname "$0")/assert-not-production.sh" "$REF" || exit 1   # shared guard, on top of the checks below

# Hard gate, before anything is sent anywhere.
[ "$REF" != "$PRODUCTION_REF" ] || fail "refusing: $REF is the PRODUCTION project. Fixtures are for staging only."
[ "$REF" = "$STAGING_REF" ] || fail "refusing: $REF is not the staging project ($STAGING_REF)."
[ -n "$TOKEN" ] || fail "STAGING_SUPABASE_ACCESS_TOKEN is not set."
command -v jq >/dev/null || fail "jq is needed."

dir=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp)
trap 'rm -f "$out"' EXIT

# Runs one SQL text on staging as postgres (Management API); prints the result rows (JSON array).
run_sql() {
  local code
  code=$(jq -Rs '{query: .}' | curl -sS -o "$out" -w '%{http_code}' --max-time 60 --retry 2 --retry-delay 5 \
    -X POST "$API/v1/projects/$REF/database/query" \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' --data-binary @-) || code=000
  if [ "$code" != 200 ] && [ "$code" != 201 ]; then
    echo "staging-fixtures: the Management API answered $code:" >&2
    cat "$out" >&2; echo >&2
    return 1
  fi
  cat "$out"
}

echo "Topping up fixtures on staging ($REF)..."
result=$(run_sql < "$dir/staging-fixtures.sql") || fail "the fixtures SQL failed (nothing was changed: it runs in one transaction)."
echo "Created: $(jq -r '.[0].created' <<<"$result")"

# Read-only check of everything the SQL guarantees (a-j in staging-fixtures.sql).
verify=$(run_sql <<'SQL'
with who as (
  select c.workspace_id as ws, c.user_id as client, k.user_id as coach
  from public.workspace_members c
  join auth.users cu on cu.id = c.user_id and cu.email = 'test-client@sovafit.app'
  join public.workspace_members k on k.workspace_id = c.workspace_id and k.role in ('owner', 'staff')
  join auth.users ku on ku.id = k.user_id and ku.email = 'smoke@sovafit.app'
  where c.role = 'client'
  order by c.created_at
  limit 1
), d as (
  select who.*, public.client_today(who.client, who.ws) as today from who
), planned as (
  select w.id, w.scheduled_on from public.workouts w, d
  where w.workspace_id = d.ws and w.client_id = d.client and w.name like 'Fixture · %'
    and w.scheduled_on >= d.today
    and not exists (select 1 from public.workout_logs l where l.workout_id = w.id and l.status <> 'discarded')
), weeks as (
  -- From Dana today to the Sunday of next week (her time zone), and the plans that run on any of those days.
  select g::date as day from d, generate_series(d.today, d.today - (extract(isodow from d.today)::integer - 1) + 13,
    interval '1 day') g
), plans as (
  select distinct a.version_id from public.client_meal_plans a, d
  where a.workspace_id = d.ws and a.client_id = d.client
    and exists (select 1 from weeks where weeks.day between a.starts_on and a.ends_on)
)
select
  (select today from d) as client_today,
  exists (select 1 from public.metric_entries x, d
    where x.workspace_id = d.ws and x.client_id = d.client and x.entered_by_role = 'coach') as a_coach_metric_value,
  exists (select 1 from public.metric_entries x, d
    where x.workspace_id = d.ws and x.client_id = d.client and x.entered_by_role = 'client') as b_client_metric_value,
  exists (select 1 from planned, d where planned.scheduled_on = d.today) as c_workout_today,
  exists (select 1 from planned, d where planned.scheduled_on = d.today + 1) as c_workout_tomorrow,
  exists (select 1 from planned
    join public.workout_exercises we on we.workout_id = planned.id
    join public.exercises e on e.id = we.exercise_id
    where coalesce(e.tracking_type_v2, e.tracking_type) = 'cardio_incline' and we.tracking_type is null) as d_cardio_workout,
  exists (select 1 from public.custom_metrics m, d
    where m.workspace_id = d.ws and m.created_by_role = 'coach' and m.archived_at is null
      and (m.client_id is null or m.client_id = d.client)) as e_coach_custom_metric,
  not exists (select 1 from weeks, d where not exists (select 1 from public.client_meal_plans a
    join public.meal_plans m on m.id = a.plan_id
    where a.workspace_id = d.ws and a.client_id = d.client and weeks.day between a.starts_on and a.ends_on
      and (m.name = 'Fixture · Shopping week' or m.name not like 'Fixture · %')))
    as h_meal_plan_this_and_next_week,
  exists (select 1 from plans
    where exists (select 1 from public.meal_plan_items i where i.version_id = plans.version_id and i.kind = 'food'
        and (i.name ilike 'Milk%' or i.name ilike 'Orange juice%'))
      and exists (select 1 from public.meal_plan_items i
        join public.recipe_versions rv on rv.id = i.recipe_version_id
        join public.recipe_ingredients ri on ri.recipe_id = rv.recipe_id
        where i.version_id = plans.version_id and i.kind = 'recipe' and ri.name ilike 'Oil, olive%')) as i_meal_plan_liquids,
  exists (select 1 from plans
    where exists (select 1 from public.meal_plan_items i where i.version_id = plans.version_id and i.alt_group is null
        group by i.week, i.day, i.slot having count(*) >= 2)
      and exists (select 1 from public.meal_plan_items i where i.version_id = plans.version_id and i.alt_group is not null
        group by i.week, i.day, i.slot, i.alt_group having count(*) >= 2)
      and exists (select 1 from public.meal_plan_items i where i.version_id = plans.version_id and i.kind = 'pick')
      and exists (select 1 from generate_series(1, 7) wd where not exists (select 1 from public.meal_plan_items i
        where i.version_id = plans.version_id and i.week = 1 and i.day = wd))
      and (select count(distinct r.id) from public.meal_plan_items i
        join public.recipe_versions rv on rv.id = i.recipe_version_id join public.recipes r on r.id = rv.recipe_id
        where i.version_id = plans.version_id and r.cook_minutes is not null) >= 2) as i_meal_plan_slot_kinds,
  exists (select 1 from public.client_meal_plan_choices c join public.client_meal_plans a on a.id = c.assignment_id, d
    where a.workspace_id = d.ws and a.client_id = d.client and c.kind = 'swap'
      and c.day between d.today and d.today - (extract(isodow from d.today)::integer - 1) + 13
      and c.day between a.starts_on and a.ends_on) as j_meal_swapped,
  exists (select 1 from public.recipes r, d
    where r.workspace_id = d.ws and r.owner_id = d.client and r.owner_role = 'client'
      and r.name = 'Fixture · Egg and rice bowl' and r.deleted_at is null) as f_client_recipe,
  exists (select 1 from public.scanned_foods sf, d where sf.user_id = d.client) as g_scanned_foods,
  (select count(*) from planned) as unstarted_fixture_workouts,
  exists (select 1 from public.coach_secure_sessions s, d where s.user_id = d.coach and s.expires_at > now())
    as coach_session_live
SQL
) || fail "the verify query failed."

jq -r '.[0] | to_entries[] | "  \(.key): \(.value)"' <<<"$verify"
missing=$(jq -r '[.[0] | to_entries[] | select((.key | test("^[a-j]_")) and .value != true) | .key] | join(" ")' <<<"$verify")
if [ -n "$missing" ]; then
  echo "staging-fixtures: missing after the top-up: $missing" >&2
  if [ "$(jq -r '.[0].coach_session_live' <<<"$verify")" != true ]; then
    echo "staging-fixtures: the smoke coach has no live secure session, so coach-side fixtures could not be written." \
      "Sign in as smoke@sovafit.app on https://test.sovafit.app (or run Deploy staging, whose smoke test signs in), then rerun." >&2
  fi
  case "$missing" in *_meal_*)
    echo "staging-fixtures: the meal plan is assigned only where Dana has no other plan from that day on, except plans named 'Fixture · ...'" \
      "(see \"Created\" above). End her other plan on https://test.sovafit.app, then rerun." >&2 ;;
  esac
  exit 1
fi
echo "All staging fixtures present."
