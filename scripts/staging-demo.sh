#!/usr/bin/env bash
# Adds the marketing-screenshot demo data (scripts/staging-demo.sql) to STAGING, then checks it is all there.
# Every run sets the three demo accounts' password to STAGING_DEMO_PASSWORD (new or existing accounts).
# Staging only: refuses every project but the staging one, and production by name. Safe to run again (adds only what is missing).
#
#   STAGING_SUPABASE_ACCESS_TOKEN=$(security find-generic-password -s sovafit-staging-access-token -w) \
#   STAGING_DEMO_PASSWORD='...' bash scripts/staging-demo.sh
#
# STAGING_DEMO_PASSWORD (8+ characters) is the sign-in password of the three demo accounts; it is read from the
# environment, sent to the SQL, and never printed (any API error text is scrubbed of it first).
# STAGING_SUPABASE_PROJECT_REF is optional locally (defaults to the staging ref).
# Exit 1 when the SQL fails or anything is missing afterwards.
set -euo pipefail

STAGING_REF=ebyatnchismchxdlgjnl
PRODUCTION_REF=vfjnnofocxbpnhwpvkva
REF=${STAGING_SUPABASE_PROJECT_REF:-$STAGING_REF}
TOKEN=${STAGING_SUPABASE_ACCESS_TOKEN:-}
# Fixed: never from the environment, so the token and the password can only go to Supabase.
API=https://api.supabase.com

fail() { echo "staging-demo: $1" >&2; exit 1; }
bash "$(dirname "$0")/assert-not-production.sh" "$REF" || exit 1   # shared guard, on top of the checks below

# Hard gate, before anything is sent anywhere.
[ "$REF" != "$PRODUCTION_REF" ] || fail "refusing: $REF is the PRODUCTION project. Demo data is for staging only."
[ "$REF" = "$STAGING_REF" ] || fail "refusing: $REF is not the staging project ($STAGING_REF)."
[ -n "$TOKEN" ] || fail "STAGING_SUPABASE_ACCESS_TOKEN is not set."
[ -n "${STAGING_DEMO_PASSWORD:-}" ] || fail "STAGING_DEMO_PASSWORD is not set."
[ "${#STAGING_DEMO_PASSWORD}" -ge 8 ] || fail "STAGING_DEMO_PASSWORD must be at least 8 characters."
command -v jq >/dev/null || fail "jq is needed."

dir=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp)
trap 'rm -f "$out"' EXIT

# Runs one SQL text on staging as postgres (Management API); prints the result rows (JSON array).
# $1 = "demo" puts the password into the placeholder of the SQL (SQL-quoted; it never appears in a command line).
run_sql() {
  local code
  code=$(jq -Rs --arg mode "$1" '{query: (if $mode == "demo"
      then gsub("__DEMO_PASSWORD__"; (env.STAGING_DEMO_PASSWORD | gsub("'"'"'"; "'"'"''"'"'")))
      else . end)}' \
    | curl -sS -o "$out" -w '%{http_code}' --max-time 120 --retry 2 --retry-delay 5 \
    -X POST "$API/v1/projects/$REF/database/query" \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' --data-binary @-) || code=000
  if [ "$code" != 200 ] && [ "$code" != 201 ]; then
    echo "staging-demo: the Management API answered $code:" >&2
    # Never echo the password, even if the API repeats the query text back.
    jq -Rr 'split(env.STAGING_DEMO_PASSWORD) | join("***")' "$out" >&2 || echo "(unreadable response)" >&2
    echo >&2
    return 1
  fi
  cat "$out"
}

echo "Adding demo data on staging ($REF)..."
result=$(run_sql demo < "$dir/staging-demo.sql") || fail "the demo SQL failed (nothing was changed: it runs in one transaction)."
echo "Created: $(jq -r '.[0].created' <<<"$result")"

# Read-only check of everything the demo needs.
verify=$(run_sql plain <<'SQL'
with ws as (
  select w.id from public.workspaces w
  join public.workspace_members m on m.workspace_id = w.id and m.role = 'owner'
  join auth.users u on u.id = m.user_id and u.email = 'demo-coach@sovafit.app'
  where w.name = 'Demo Coaching' limit 1
)
select
  (select count(*) from auth.users where email in ('demo-coach@sovafit.app', 'demo-marco@sovafit.app', 'demo-priya@sovafit.app')) = 3
    as accounts,
  (select is_test from public.workspaces w join ws on ws.id = w.id) as workspace_is_test,
  (select count(*) from public.workspace_members m join ws on ws.id = m.workspace_id where m.role = 'client') = 2
    as two_clients,
  exists (select 1 from public.workspace_billing b join ws on ws.id = b.workspace_id) as billing_row,
  exists (select 1 from public.programs p join ws on ws.id = p.workspace_id where p.name = 'Upper Superset') as program,
  exists (select 1 from public.workout_blocks b join public.workouts x on x.id = b.workout_id join ws on ws.id = x.workspace_id
    where x.name = 'Upper Superset' and b.kind = 'superset') as superset,
  exists (select 1 from public.workouts x join auth.users u on u.id = x.client_id and u.email = 'demo-marco@sovafit.app'
    join ws on ws.id = x.workspace_id
    where x.name = 'Upper Superset' and x.scheduled_on = public.client_today(u.id, x.workspace_id)
      and not exists (select 1 from public.workout_logs l where l.workout_id = x.id and l.status <> 'discarded'))
    as marco_unstarted_today,
  (select count(*) from public.workout_logs l join ws on ws.id = l.workspace_id
    where l.name = 'Full Body A' and l.status = 'completed'
      and l.client_id in (select id from auth.users where email in ('demo-marco@sovafit.app', 'demo-priya@sovafit.app'))) >= 2
    as two_finished_logs,
  (select count(*) from public.log_sets s join ws on ws.id = s.workspace_id where s.completed_at is not null) >= 20 as sets_logged,
  (select count(*) from public.messages m join ws on ws.id = m.workspace_id) >= 8 as chat_threads
SQL
) || fail "the verify query failed."

jq -r '.[0] | to_entries[] | "  \(.key): \(.value)"' <<<"$verify"
missing=$(jq -r '[.[0] | to_entries[] | select(.value != true) | .key] | join(" ")' <<<"$verify")
[ -z "$missing" ] || fail "missing after the run: $missing"
echo "All demo data present. The three demo passwords are now STAGING_DEMO_PASSWORD (reset on every run)."
echo "Sign in as demo-coach@, demo-marco@ or demo-priya@sovafit.app."
