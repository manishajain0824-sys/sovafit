#!/usr/bin/env bash
# Decides which CI work a change can affect. Reads changed file paths (one per line) on stdin and prints
#   full=<true|false>    run the e2e suite (web shards, admin e2e, visual)
#   db=<true|false>      run the db job (pgTAP, Edge Function tests, integration)
#   deploy=<true|false>  deploy staging
# Fails closed: an empty list, an odd path or any path not listed below as safe means everything runs.
# Isolated dev tooling (scripts/review-bot|batch|sessions/**, scripts/review-record-eval.sh and .unit.test.ts) is safe
# too: on a PR `check` runs turbo --affected plus test:review-bot, test:batch and test:sessions. scripts/ci/** (this script), other scripts/** and the marker path `:non-regular-change` (the workflow adds it
# for symlink/mode changes, on PRs and pushes) run everything.
# Safe (needs no e2e, db or deploy): docs (docs/**, *.md anywhere), Claude Code config (.claude/**, .worktreeinclude)
# and the iOS/Android app (apps/mobile/**). `check` always runs. Web and admin code run e2e but not db. Anything else
# (packages/**, supabase/**, scripts/**, workflows, lockfile, root config, unknown paths) runs everything.
# Tests: bash scripts/ci/test-classify-changes.sh. Policy: docs/runbooks/ci.md.
# --main (pushes to main, which Deploy staging trusts): only docs and Claude Code config are skipped; mobile still runs
# e2e and db, and web/admin code also runs db, exactly as before this script existed. `deploy` is unaffected.
main=false; [ "${1:-}" = "--main" ] && main=true
set -u
full=false; db=false; deploy=false; seen=0
while IFS= read -r f || [ -n "$f" ]; do
  [ -n "$f" ] || continue
  seen=1
  case "$f" in
    /* | *..* | *\\* ) full=true; db=true; deploy=true; continue ;;
  esac
  case "$f" in
    docs/* | *.md | .claude/* | .worktreeinclude) ;;
    # Isolated dev tooling: `check` runs its own tests (test:review-bot, test:batch, test:sessions). Exact allowlist.
    scripts/review-bot/* | scripts/batch/* | scripts/sessions/* | scripts/review-record-eval.sh | scripts/review-record-eval.unit.test.ts) ;;
    apps/mobile/*) if [ "$main" = true ]; then full=true; db=true; fi ;;
    apps/web/* | apps/admin/* | packages/design-tokens/*) full=true; deploy=true; [ "$main" = true ] && db=true ;;
    *) full=true; db=true; deploy=true ;;
  esac
done
if [ "$seen" = 0 ]; then full=true; db=true; deploy=true; fi
printf 'full=%s\ndb=%s\ndeploy=%s\n' "$full" "$db" "$deploy"
