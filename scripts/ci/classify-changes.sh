#!/usr/bin/env bash
# Decides which CI work a change can affect. Reads changed file paths (one per line) on stdin and prints
#   full=<true|false>    run any e2e at all (= web or admin or visual)
#   web=<true|false>     run the web e2e shards
#   admin=<true|false>   run the admin e2e job
#   visual=<true|false>  run the visual regression job (web + admin screenshots)
#   db=<true|false>      run the db job (pgTAP, Edge Function tests, integration)
#   deploy=<true|false>  deploy staging
# Fails closed: an empty list, an odd path or any path not listed below as safe means everything runs.
# Isolated dev tooling (scripts/review-bot|batch|sessions/**, scripts/review-record-eval.sh and .unit.test.ts) is safe
# too: on a PR `check` runs turbo --affected plus test:review-bot, test:batch and test:sessions. scripts/ci/** (this script), other scripts/** and the marker path `:non-regular-change` (the workflow adds it
# for symlink/mode changes, on PRs and pushes) run everything.
# Safe (needs no e2e, db or deploy): docs (docs/**, *.md anywhere), Claude Code config (.claude/**, .worktreeinclude)
# and the iOS/Android app (apps/mobile/**). `check` always runs (turbo --affected: typecheck, lint, tests of the changed
# packages and their dependents).
# Feature-level selection (PRs only; apps do not import each other, only packages/shared and packages/design-tokens):
#   web UI/pages only (apps/web components, non-sensitive app pages, public, e2e helpers): web shards + visual, no admin e2e, no db
#   web spec files only (apps/web/e2e/*.spec.ts): web shards, no visual.  e2e/visual/** only: visual job, no web shards.
#   admin UI/pages only (same for apps/admin):                                          admin e2e + visual, no web shards, no db
#   web/admin sensitive paths (proxy/middleware, api routes, auth, invite, security, lib/**, worker, config, package.json,
#     anything else outside the allowlists above): everything incl. db
#   packages/design-tokens: web + admin + visual, no db.  packages/shared, supabase/**, scripts/**, workflows, lockfile,
#     root config, unknown paths: everything.
# Tests: bash scripts/ci/test-classify-changes.sh. Policy: docs/runbooks/ci.md. Replay: docs/metrics/ci-selection-replay.md.
# --main (pushes to main, which Deploy staging trusts): no feature selection. Only docs and Claude Code config are skipped;
# mobile still runs e2e and db, and web/admin code also runs all e2e and db. `deploy` is unaffected.
main=false; [ "${1:-}" = "--main" ] && main=true
set -u
web=false; admin=false; visual=false; db=false; deploy=false; seen=0
all() { web=true; admin=true; visual=true; db=true; deploy=true; }
while IFS= read -r f || [ -n "$f" ]; do
  [ -n "$f" ] || continue
  seen=1
  case "$f" in
    /* | *..* | *\\* ) all; continue ;;
  esac
  case "$f" in
    docs/* | *.md | .claude/* | .worktreeinclude) ;;
    # Isolated dev tooling: `check` runs its own tests (test:review-bot, test:batch, test:sessions). Exact allowlist.
    scripts/review-bot/* | scripts/batch/* | scripts/sessions/* | scripts/review-record-eval.sh | scripts/review-record-eval.unit.test.ts) ;;
    apps/mobile/*) if [ "$main" = true ]; then all; deploy=false; fi ;;
    # Sensitive paths of the web/admin apps: the full suite incl. db (checked before the allowlists below).
    apps/web/src/proxy* | apps/web/src/middleware* | apps/web/src/lib/* | apps/web/src/worker/* | apps/web/src/app/api/* \
      | apps/web/src/app/auth/* | 'apps/web/src/app/(auth)/'* | apps/web/src/app/invite/* | apps/web/src/app/security/* \
      | apps/web/src/app/csp-report/* | apps/web/src/app/layout.tsx | apps/web/src/app/error.tsx | apps/web/src/app/global-error.tsx \
      | apps/admin/src/proxy* | apps/admin/src/middleware* | apps/admin/src/lib/* | apps/admin/src/app/api/* \
      | apps/admin/src/app/auth/* | apps/admin/src/app/mfa/* | apps/admin/src/app/sign-in/* | apps/admin/src/app/csp-report/* \
      | apps/admin/src/app/layout.tsx | apps/admin/src/app/not-authorised/*) all ;;
    # Spec-only e2e changes: a top-level web spec file is run by the web shards only (the visual job runs e2e/visual/**, which
    # imports e2e/helpers.ts but never a spec), and the visual files and baselines are run by the visual job only.
    apps/web/e2e/visual/*) visual=true; deploy=true; [ "$main" = true ] && all ;;
    apps/web/e2e/*/*) web=true; visual=true; deploy=true; [ "$main" = true ] && all ;;
    apps/web/e2e/*.spec.ts) web=true; deploy=true; [ "$main" = true ] && all ;;
    # Allowlisted UI/page paths. Apps never import each other, so a web change cannot affect admin e2e and vice versa.
    apps/web/src/components/* | apps/web/src/app/* | apps/web/public/* | apps/web/e2e/*)
      web=true; visual=true; deploy=true; [ "$main" = true ] && all ;;
    apps/admin/src/components/* | apps/admin/src/app/* | apps/admin/e2e/*)
      admin=true; visual=true; deploy=true; [ "$main" = true ] && all ;;
    # Everything else in an app (config, package.json, scripts, wrangler, tests outside e2e/): everything.
    apps/web/* | apps/admin/*) all ;;
    packages/design-tokens/*) web=true; admin=true; visual=true; deploy=true; [ "$main" = true ] && db=true ;;
    *) all ;;
  esac
done
if [ "$seen" = 0 ]; then all; fi
full=false; { [ "$web" = true ] || [ "$admin" = true ] || [ "$visual" = true ]; } && full=true
printf 'full=%s\nweb=%s\nadmin=%s\nvisual=%s\ndb=%s\ndeploy=%s\n' "$full" "$web" "$admin" "$visual" "$db" "$deploy"
