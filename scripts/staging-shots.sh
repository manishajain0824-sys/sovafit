#!/usr/bin/env bash
# Adds the marketing-screenshot shots data (scripts/staging-shots.sql) to STAGING, then checks it is all there.
# Staging only: refuses every project but the staging one, and production by name. Safe to run again (adds only what is missing).
#
#   STAGING_SUPABASE_ACCESS_TOKEN=$(security find-generic-password -s sovafit-staging-access-token -w) \
#   bash scripts/staging-shots.sh
#
# The sign-in password of the three shot-* accounts is random: the first run writes it to scripts/staging-shots.local.json
# in the main checkout (git-ignored, chmod 600, never printed or logged); re-runs reuse it and set the accounts back to it.
# Chats that need to sign in read it from that file. It is never committed (the repo is public).
# STAGING_SUPABASE_PROJECT_REF is optional locally (defaults to the staging ref).
# Exit 1 when the SQL fails or anything is missing afterwards.
set -euo pipefail

STAGING_REF=ebyatnchismchxdlgjnl
PRODUCTION_REF=vfjnnofocxbpnhwpvkva
REF=${STAGING_SUPABASE_PROJECT_REF:-$STAGING_REF}
TOKEN=${STAGING_SUPABASE_ACCESS_TOKEN:-}
API=https://api.supabase.com   # fixed on purpose: the staging token must never go anywhere else

fail() { echo "staging-shots: $1" >&2; exit 1; }
bash "$(dirname "$0")/assert-not-production.sh" "$REF" || exit 1   # shared guard, on top of the checks below

# Hard gate, before anything is sent anywhere.
[ "$REF" != "$PRODUCTION_REF" ] || fail "refusing: $REF is the PRODUCTION project. These accounts are for staging only."
[ "$REF" = "$STAGING_REF" ] || fail "refusing: $REF is not the staging project ($STAGING_REF)."
[ -n "$TOKEN" ] || fail "STAGING_SUPABASE_ACCESS_TOKEN is not set."
command -v jq >/dev/null || fail "jq is needed."

# Password fixture: read it, or make one on the first run (random, 24 characters, owner-only file).
FIXTURE=${STAGING_SHOTS_FIXTURE:-$HOME/sovafit/scripts/staging-shots.local.json}
if [ -s "$FIXTURE" ]; then
  STAGING_SHOTS_PASSWORD=$(jq -r '.password // empty' "$FIXTURE") || fail "$FIXTURE is not valid JSON."
else
  STAGING_SHOTS_PASSWORD=$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 24 || true)
  [ "${#STAGING_SHOTS_PASSWORD}" -eq 24 ] || fail "could not make a random password."
  # The password goes in through the environment, never as an argument (arguments show in `ps`).
  export STAGING_SHOTS_PASSWORD
  (umask 077; jq -n '{password: env.STAGING_SHOTS_PASSWORD, accounts: ["shot-coach@sovafit.app", "shot-marco@sovafit.app", "shot-priya@sovafit.app"]}' > "$FIXTURE")
  echo "Made a new password file: $FIXTURE"
fi
# Owner-only, also for a file made earlier with looser rights.
chmod 600 "$FIXTURE"

[ "${#STAGING_SHOTS_PASSWORD}" -ge 8 ] || fail "the password in $FIXTURE is missing or shorter than 8 characters."
export STAGING_SHOTS_PASSWORD

dir=$(cd "$(dirname "$0")" && pwd)
out=$(mktemp)
trap 'rm -f "$out"' EXIT

# Runs one SQL text on staging as postgres (Management API); prints the result rows (JSON array).
# $1 = "shots" puts the password into the placeholder of the SQL (SQL-quoted; it never appears in a command line).
run_sql() {
  local code
  code=$(jq -Rs --arg mode "$1" '{query: (if $mode == "shots"
      then gsub("__SHOTS_PASSWORD__"; (env.STAGING_SHOTS_PASSWORD | gsub("'"'"'"; "'"'"''"'"'")))
      else . end)}' \
    | curl -sS -o "$out" -w '%{http_code}' --max-time 120 --retry 2 --retry-delay 5 \
    -X POST "$API/v1/projects/$REF/database/query" \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' --data-binary @-) || code=000
  if [ "$code" != 200 ] && [ "$code" != 201 ]; then
    echo "staging-shots: the Management API answered $code:" >&2
    # Never echo the password, even if the API repeats the query text back.
    jq -Rr 'split(env.STAGING_SHOTS_PASSWORD) | join("***")' "$out" >&2 || echo "(unreadable response)" >&2
    echo >&2
    return 1
  fi
  cat "$out"
}

echo "Adding shots data on staging ($REF)..."
result=$(run_sql shots < "$dir/staging-shots.sql") || fail "the shots SQL failed (nothing was changed: it runs in one transaction)."
echo "Created: $(jq -r '.[0].created' <<<"$result")"

# Read-only check of everything the shots needs.
verify=$(run_sql plain <<'SQL'
with ws as (
  select w.id from public.workspaces w
  join public.workspace_members m on m.workspace_id = w.id and m.role = 'owner'
  join auth.users u on u.id = m.user_id and u.email = 'shot-coach@sovafit.app'
  where w.name = 'Shots Coaching' limit 1
)
select
  (select count(*) from auth.users where email in ('shot-coach@sovafit.app', 'shot-marco@sovafit.app', 'shot-priya@sovafit.app')) = 3
    as accounts,
  (select is_test from public.workspaces w join ws on ws.id = w.id) as workspace_is_test,
  (select count(*) from public.workspace_members m join ws on ws.id = m.workspace_id where m.role = 'client') = 2
    as two_clients,
  exists (select 1 from public.workspace_billing b join ws on ws.id = b.workspace_id) as billing_row,
  exists (select 1 from public.programs p join ws on ws.id = p.workspace_id where p.name = 'Upper Superset') as program,
  exists (select 1 from public.workout_blocks b join public.workouts x on x.id = b.workout_id join ws on ws.id = x.workspace_id
    where x.name = 'Upper Superset' and b.kind = 'superset') as superset,
  exists (select 1 from public.workouts x join auth.users u on u.id = x.client_id and u.email = 'shot-marco@sovafit.app'
    join ws on ws.id = x.workspace_id
    where x.name = 'Upper Superset' and x.scheduled_on = public.client_today(u.id, x.workspace_id)
      and not exists (select 1 from public.workout_logs l where l.workout_id = x.id and l.status <> 'discarded'))
    as marco_unstarted_today,
  (select count(*) from public.workout_logs l join ws on ws.id = l.workspace_id
    where l.name = 'Full Body A' and l.status = 'completed'
      and l.client_id in (select id from auth.users where email in ('shot-marco@sovafit.app', 'shot-priya@sovafit.app'))) >= 2
    as two_finished_logs,
  (select count(*) from public.log_sets s join ws on ws.id = s.workspace_id where s.completed_at is not null) >= 20 as sets_logged,
  (select count(*) from public.messages m join ws on ws.id = m.workspace_id) >= 8 as chat_threads
SQL
) || fail "the verify query failed."

jq -r '.[0] | to_entries[] | "  \(.key): \(.value)"' <<<"$verify"
missing=$(jq -r '[.[0] | to_entries[] | select(.value != true) | .key] | join(" ")' <<<"$verify")
[ -z "$missing" ] || fail "missing after the run: $missing"
echo "All shots data present. Sign in as shot-coach@, shot-marco@ or shot-priya@sovafit.app with the password in $FIXTURE."
