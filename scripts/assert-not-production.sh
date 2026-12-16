#!/usr/bin/env bash
# Refuses (exit 1) when the environment or any argument points at the PRODUCTION Supabase project.
# Called at the top of every test, e2e, Maestro, seed and CI entry point that can write. No override flag, on purpose.
#   bash scripts/assert-not-production.sh [url-or-value ...]
#   bash scripts/assert-not-production.sh --production-smoke    (ONE narrow exception, see below)
# Checks every env var whose name mentions SUPABASE, DATABASE, POSTGRES, DB_URL/DB_HOST/DB_USER or starts with PG
# (PGHOST, PGUSER ...), plus the arguments, plus the linked project (supabase/.temp/project-ref, pooler-url), for the
# production project ref (its URL, db host and pooler user all contain it). Percent-encoded values are decoded too. Variables named
# PRODUCTION_* are skipped: they are deploy config that holds the production ref by design. Compares refs only, and
# never prints a value, only the variable name.
# The one exception: the post-deploy READ-ONLY production smoke (apps/web/playwright.staging.config.ts, run by
# .github/workflows/_deploy.yml) passes --production-smoke AND the step sets PRODUCTION_SMOKE_TARGET=production. Both are
# needed; the flag alone (or the variable alone, for any other entry point) changes nothing.
# The ref lives in scripts/guard/production-ref.txt (the one place). Tests: scripts/guard/test/run.sh.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
REF=$(tr -d '[:space:]' < "$HERE/guard/production-ref.txt" 2>/dev/null | tr 'A-Z' 'a-z')
[ -n "$REF" ] || { echo "assert-not-production: cannot read the production ref; refusing to continue." >&2; exit 1; }

if [ "${1:-}" = "--production-smoke" ] && [ "${PRODUCTION_SMOKE_TARGET:-}" = "production" ]; then exit 0; fi

# Lower-case, and with %XX escapes decoded as well, so an encoded ref or host cannot slip through.
norm() { local e d; e=$(printf %s "$1" | sed 's/%\([0-9A-Fa-f][0-9A-Fa-f]\)/\\x\1/g'); d=$(printf '%b' "$e" 2>/dev/null || printf %s "$1"); printf '%s\n%s' "$1" "$d" | tr 'A-Z' 'a-z'; }
has_ref() { case "$(norm "$1")" in *"$REF"*) return 0 ;; esac; return 1; }

hit=""
while IFS='=' read -r -d '' name value; do
  case "$name" in PRODUCTION_*) continue ;; esac
  case "$(printf %s "$name" | tr 'a-z' 'A-Z')" in
    *SUPABASE*|*DATABASE*|*POSTGRES*|PG*|*DB_URL*|*DB_HOST*|*DB_USER*)
      has_ref "$value" && hit="$hit $name" ;;
  esac
done < <(env -0)
i=0
for a in "$@"; do
  i=$((i + 1))
  has_ref "$a" && hit="$hit argument-$i"
done
for f in project-ref pooler-url; do
  [ -f "$HERE/../supabase/.temp/$f" ] && has_ref "$(cat "$HERE/../supabase/.temp/$f")" && hit="$hit supabase/.temp/$f(linked project)"
done

if [ -n "$hit" ]; then
  echo "REFUSING: this points at the PRODUCTION database (found in:$hit)." >&2
  echo "Tests, e2e, Maestro, seeds and CI scripts only run against local or staging. Unset it or use the local/staging value." >&2
  exit 1
fi
