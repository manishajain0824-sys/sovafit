#!/usr/bin/env bash
# Refuses (exit 1) when the environment or any argument points at the PRODUCTION Supabase project.
# Called at the top of every test, e2e, Maestro, seed and CI entry point that can write. No override flag, on purpose.
#   bash scripts/assert-not-production.sh [url-or-value ...]
# Checks every env var whose name mentions SUPABASE, DATABASE, POSTGRES, PGHOST or DB_URL/DB_HOST (case-insensitive),
# plus the arguments, for the production project ref (its URL, db host and pooler user all contain it). Variables named
# PRODUCTION_* are skipped: they are deploy config that holds the production ref by design. Compares refs only, and
# never prints a value, only the variable name.
# The ref lives in scripts/guard/production-ref.txt (the one place). Tests: scripts/guard/test/run.sh.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REF=$(tr -d '[:space:]' < "$HERE/guard/production-ref.txt" 2>/dev/null | tr 'A-Z' 'a-z')
[ -n "$REF" ] || { echo "assert-not-production: cannot read the production ref; refusing to continue." >&2; exit 1; }

hit=""
while IFS='=' read -r -d '' name value; do
  case "$name" in PRODUCTION_*) continue ;; esac
  case "$(printf %s "$name" | tr 'a-z' 'A-Z')" in
    *SUPABASE*|*DATABASE*|*POSTGRES*|*PGHOST*|*DB_URL*|*DB_HOST*)
      case "$(printf %s "$value" | tr 'A-Z' 'a-z')" in *"$REF"*) hit="$hit $name" ;; esac ;;
  esac
done < <(env -0)
i=0
for a in "$@"; do
  i=$((i + 1))
  case "$(printf %s "$a" | tr 'A-Z' 'a-z')" in *"$REF"*) hit="$hit argument-$i" ;; esac
done

if [ -n "$hit" ]; then
  echo "REFUSING: this points at the PRODUCTION database (found in:$hit)." >&2
  echo "Tests, e2e, Maestro, seeds and CI scripts only run against local or staging. Unset it or use the local/staging value." >&2
  exit 1
fi
