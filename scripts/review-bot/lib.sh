# shellcheck shell=bash
# Review-bot signer library (bash 3.2 compatible). Sourced by review-pr (prod) and review-pr-test (tests).
# SIGNER domain: the only code that touches the App key, mints tokens and posts. Needs a config that defines:
#   REPO BOT_ID APP_ID INSTALL_ID API_URL KEY_FILE STATE_DIR LOG_FILE WORK_ROOT [WORK_GROUP] MAX_CONCURRENT
#   REVIEW_TIMEOUT and the function run_runner <workdir> (runs the reviewer in the other domain).
# Exit codes: 0 posted | 10 replay | 11 flip | 12 stale | 13 max reviews | 14 bad reviewer output | 15 bad base/PR
#             16 scope too low | 17 API/other failure | 64 usage | 70 integrity | 75 busy
MAX_REVIEWS_PER_SHA=3
umask 077

die() { local code=$1; shift; log_event "refused" "code=$code $*"; echo "review-bot: $*" >&2; exit "$code"; }

# Audit log: append-only, fixed vocabulary only. Callers must never pass API bodies, tokens or reviewer text.
log_event() {
  [ -n "${LOG_FILE:-}" ] || return 0
  printf '%s pid=%s pr=%s sha=%s event=%s %s\n' "$(date -u +%FT%TZ)" "$$" "${PR:--}" "${SHA:--}" "$1" "${2:-}" >>"$LOG_FILE" 2>/dev/null || true
}

validate_args() { # exactly one arg: a positive integer without leading zero
  [ "$#" -eq 1 ] || { echo "usage: review-pr <pr-number>" >&2; exit 64; }
  case "$1" in ''|*[!0-9]*|0*) echo "usage: review-pr <pr-number> (digits only)" >&2; exit 64;; esac
  [ "${#1}" -le 7 ] || { echo "usage: PR number too long" >&2; exit 64; }
}

# Drop every inherited variable (HOME, TMPDIR, PWD, LANG included: the entry sets HOME itself); only TEST_* survive for the test entry.
scrub_env() {
  local v
  for v in $(compgen -e); do
    case "$v" in TEST_*) ;; *) unset "$v" 2>/dev/null || true;; esac
  done
  export PATH=/usr/bin:/bin:/usr/sbin:/sbin LC_ALL=C
}

# ---------- state dir (symlink / ownership checked; everything keyed by sha) ----------
secure_dir() { # $1 dir; create if missing; refuse symlinks, wrong owner, loose mode
  local d=$1
  [ ! -L "$d" ] || die 17 "state path is a symlink"
  [ -d "$d" ] || mkdir -m 700 "$d" 2>/dev/null || [ -d "$d" ] || die 17 "cannot create state dir"
  [ ! -L "$d" ] && [ -d "$d" ] || die 17 "state path is a symlink"
  [ "$(stat -f '%u' "$d")" = "$(id -u)" ] || die 17 "state dir not owned by signer"
  [ "$(stat -f '%Lp' "$d")" = "700" ] || die 17 "state dir mode must be 700"
}
init_state() {
  secure_dir "$STATE_DIR"
  secure_dir "$STATE_DIR/locks"; secure_dir "$STATE_DIR/slots"; secure_dir "$STATE_DIR/sha"
}
write_atomic() { # $1 file $2 content ; never writes through a symlink
  local f=$1 t
  [ ! -L "$f" ] || die 17 "state file is a symlink"
  t=$(mktemp "$(dirname "$f")/.tmp.XXXXXX") || die 17 "state write failed"
  printf '%s\n' "$2" >"$t" && mv -f "$t" "$f" || die 17 "state write failed"
}
RS=""
read_state() { # $1 file -> sets RS (empty if absent); refuses symlinks. Call directly, never in $(...), so die aborts.
  [ ! -L "$1" ] || die 17 "state file is a symlink"
  RS=""; if [ -f "$1" ]; then RS=$(cat "$1"); fi
}

# ---------- locks: mkdir is atomic; stale locks (dead pid) are taken over by rename ----------
LOCKS_HELD=""
lock_stale() { # $1 dir: owner pid is dead, or there is no pid for >= 5 s (a crash between mkdir and the pid write)
  local p m; p=$(cat "$1/pid" 2>/dev/null || true)
  if [ -n "$p" ]; then ! kill -0 "$p" 2>/dev/null; return; fi
  m=$(stat -f %m "$1" 2>/dev/null) || return 1
  [ $(( $(date +%s) - m )) -ge 5 ]
}
try_lock() { # $1 dir ; returns 1 if busy. A stale lock is taken over under a guard dir
  local d=$1 g="$1.tk"   # (only one taker at a time, and staleness is re-checked INSIDE the guard, so a live lock is never removed)
  if mkdir "$d" 2>/dev/null; then echo $$ >"$d/pid"; LOCKS_HELD="$LOCKS_HELD $d"; return 0; fi
  if lock_stale "$d"; then
    if mkdir "$g" 2>/dev/null; then
      if lock_stale "$d"; then rm -rf "$d"; fi
      rm -rf "$g"
      mkdir "$d" 2>/dev/null && { echo $$ >"$d/pid"; LOCKS_HELD="$LOCKS_HELD $d"; return 0; }
    else
      # a taker that died inside the guard must not wedge the lock forever
      [ -z "$(find "$g" -maxdepth 0 -mmin +1 2>/dev/null)" ] || rm -rf "$g"
    fi
  fi
  return 1
}
wait_lock() { local i=0; while ! try_lock "$1"; do i=$((i+1)); [ "$i" -le 100 ] || return 1; sleep 0.1; done; }
unlock() { rm -rf "$1"; LOCKS_HELD=${LOCKS_HELD/ $1/}; }
release_all() { local d; for d in $LOCKS_HELD; do rm -rf "$d"; done; LOCKS_HELD=""; }

take_slot() { local i=1; while [ "$i" -le "$MAX_CONCURRENT" ]; do try_lock "$STATE_DIR/slots/slot-$i" && return 0; i=$((i+1)); done; return 1; }

# ---------- GitHub API (token only via curl config on stdin; never argv) ----------
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
mint_token() {
  local now hdr pay sig jwt resp body
  now=$(date +%s)
  hdr=$(printf '{"alg":"RS256","typ":"JWT"}' | b64url)
  pay=$(printf '{"iat":%s,"exp":%s,"iss":"%s"}' "$((now-30))" "$((now+300))" "$APP_ID" | b64url)
  sig=$(printf '%s.%s' "$hdr" "$pay" | openssl dgst -sha256 -sign "$KEY_FILE" -binary | b64url) || die 17 "signing failed"
  jwt="$hdr.$pay.$sig"
  # least privilege: this repository only; read code. Posting a PR timeline comment needs pull_requests:write (GitHub answers 403
  # to issues:write + pull_requests:read, github/rest-api-description#6994); issues stays read; contents stays read; checks read lets the autotrigger read check runs.
  body=$(jq -nc --arg r "${REPO#*/}" '{repositories:[$r],permissions:{issues:"read",contents:"read",pull_requests:"write",checks:"read"}}')
  resp=$(printf 'header = "Authorization: Bearer %s"\n' "$jwt" | curl -q -sS -K - --max-time 30 -X POST \
    -H 'Accept: application/vnd.github+json' -H 'Content-Type: application/json' --data-binary "$body" \
    "$API_URL/app/installations/$INSTALL_ID/access_tokens") || die 17 "token request failed"
  TOKEN=$(printf '%s' "$resp" | jq -r '.token // empty')
  [ -n "$TOKEN" ] || die 17 "no token returned"
  unset jwt sig resp
}
api() { # $1 METHOD $2 path [$3 accept] [$4 body-file] [$5 out-file] [$6 follow-redirects=1] -> body on stdout or in out-file
  local m=$1 p=$2 acc=${3:-application/vnd.github+json} body=${4:-} out=${5:-} follow=${6:-} args
  args=(-q -sS -K - --max-time 60 --connect-timeout 10 --max-filesize 104857600 -X "$m" -H "Accept: $acc" -w '%{http_code}')
  [ -n "$body" ] && args+=(-H 'Content-Type: application/json' --data-binary "@$body")
  # redirects only for the tarball (GitHub 302s to a storage host); curl drops the Authorization header on a host change
  [ -z "$follow" ] || args+=(-L --max-redirs 3 --proto-redir "${REDIR_PROTO:-=https}")
  local tmp; tmp=$(mktemp "$TMPDIR/rb.XXXXXX")
  local code
  code=$(printf 'header = "Authorization: Bearer %s"\n' "$TOKEN" | curl "${args[@]}" -o "$tmp" "$API_URL$p") || { rm -f "$tmp"; return 1; }
  case "$code" in 2??) ;; *) rm -f "$tmp"; API_CODE=$code; return 1;; esac
  if [ -n "$out" ]; then mv "$tmp" "$out"; else cat "$tmp"; rm -f "$tmp"; fi
}

read_pr() { # sets PR_JSON ; validates; sets HEAD
  PR_JSON=$(api GET "/repos/$REPO/pulls/$PR") || die 17 "cannot read PR (http ${API_CODE:-?})"
  [ "$(printf '%s' "$PR_JSON" | jq -r '.state')" = "open" ] || die 15 "PR is not open"
  [ "$(printf '%s' "$PR_JSON" | jq -r '.base.ref')" = "main" ] || die 15 "base is not main"
  [ "$(printf '%s' "$PR_JSON" | jq -r '.base.repo.full_name')" = "$REPO" ] || die 15 "wrong repository"
  [ "$(printf '%s' "$PR_JSON" | jq -r '.head.repo.full_name // empty')" = "$REPO" ] || die 15 "head is not in this repository (fork?)"
  HEAD=$(printf '%s' "$PR_JSON" | jq -r '.head.sha')
  BASE_SHA=$(printf '%s' "$PR_JSON" | jq -r '.base.sha')
  printf '%s' "$HEAD" | grep -Eq '^[0-9a-f]{40}$' || die 17 "bad head sha"
  printf '%s' "$BASE_SHA" | grep -Eq '^[0-9a-f]{40}$' || die 17 "bad base sha"
}

# Remote replay check: only comments by the bot (numeric id AND type Bot) count; look-alike names are ignored.
remote_record_exists() { # $1 sha ; fails closed on API errors
  local page=1 c n
  while [ "$page" -le 50 ]; do   # paginate: a record on a later page must still be seen
    c=$(api GET "/repos/$REPO/issues/$PR/comments?per_page=100&page=$page") || die 17 "cannot read PR comments"
    printf '%s' "$c" | jq -e --arg id "$BOT_ID" --arg sha "$1" \
      'any(.[]; (.user.id|tostring)==$id and .user.type=="Bot" and ((.body|split("\n")[0]|startswith("Review-Record: sha=" + $sha + " "))))' >/dev/null && return 0
    n=$(printf '%s' "$c" | jq 'length') || die 17 "bad comments page"
    [ "$n" -ge 100 ] || return 1
    page=$((page+1))
  done
  die 17 "too many comment pages (fail closed)"
}

# ---------- workdir for the reviewer: read-only copy of head + diff, no .claude/CLAUDE.md/hooks/.git ----------
build_workdir() { # $1 sha ; sets WORKDIR
  mkdir -p "$WORK_ROOT" 2>/dev/null || true
  WORKDIR=$(mktemp -d "$WORK_ROOT/pr$PR.XXXXXX") || die 17 "cannot create workdir"
  mkdir "$WORKDIR/src"
  api GET "/repos/$REPO/tarball/$1" application/vnd.github+json "" "$WORKDIR/src.tgz" 1 || die 17 "tarball fetch failed"
  # bsdtar refuses absolute paths and '..'; --no-same-owner/-permissions: never trust archive metadata
  tar -xzf "$WORKDIR/src.tgz" -C "$WORKDIR/src" --strip-components=1 --no-same-owner --no-same-permissions 2>/dev/null || die 17 "tarball extract failed"
  rm -f "$WORKDIR/src.tgz"
  # remove anything that could steer Claude Code or a shell, and every symlink
  find "$WORKDIR/src" \( -type l -o -name .claude -o -name .git -o -name .husky -o -name .github -o -name CLAUDE.md -o -name CLAUDE.local.md \
    -o -name .gitattributes -o -name .gitmodules -o -name .mcp.json -o -name .worktreeinclude -o -name .envrc \) -prune -exec rm -rf {} + 2>/dev/null || true
  # readable only by the reviewer user: prod sets WORK_GROUP (a group holding just the signer and the reviewer); no world access
  local fm=400 dm=500
  if [ -n "${WORK_GROUP:-}" ]; then fm=440 dm=550; chgrp -R "$WORK_GROUP" "$WORKDIR" || die 17 "cannot set the workdir group"; fi
  find "$WORKDIR/src" -type f -exec chmod $fm {} + ; find "$WORKDIR/src" -type d -exec chmod $dm {} +
  # the diff of EXACTLY the reviewed sha (pulls/N would follow a moving head); also used for the scope check
  api GET "/repos/$REPO/compare/$BASE_SHA...$1" application/vnd.github.diff "" "$WORKDIR/pr.diff" || die 17 "diff fetch failed"
  [ "$(wc -c <"$WORKDIR/pr.diff")" -le 5242880 ] || die 17 "diff too large"
  printf '%s' "$PR_JSON" | jq '{number, title, body, author: .user.login, changed_files}' >"$WORKDIR/pr-meta.json"
  # trusted instructions come from main, never from the PR
  api GET "/repos/$REPO/contents/.claude/agents/reviewer.md?ref=main" application/vnd.github.raw "" "$WORKDIR/main-reviewer.md" || die 17 "cannot read trusted instructions from main"
  [ -z "${WORK_GROUP:-}" ] || chgrp "$WORK_GROUP" "$WORKDIR/pr.diff" "$WORKDIR/pr-meta.json" "$WORKDIR/main-reviewer.md" || die 17 "cannot set the workdir group"
  chmod $fm "$WORKDIR/pr.diff" "$WORKDIR/pr-meta.json" "$WORKDIR/main-reviewer.md"; chmod $dm "$WORKDIR" "$WORKDIR/src"
}
revoke_token() { # best effort: the installation token dies with the run
  [ -n "${TOKEN:-}" ] || return 0
  api DELETE /installation/token >/dev/null 2>&1 || true; TOKEN=""
}
cleanup_workdir() { [ -n "${WORKDIR:-}" ] && [ -d "$WORKDIR" ] && { chmod -R u+w "$WORKDIR" 2>/dev/null; rm -rf "$WORKDIR"; }; return 0; }

# Strict parser. Line 1 must be exactly {"verdict":"approve|fix-first","scope":"full|scoped|security"}.
# Optional: line 2 exactly ---FINDINGS--- then free text (untrusted; only used for fix-first, always sanitized). Anything else is rejected.
parse_verdict() { # $1 raw ; sets VERDICT SCOPE FINDINGS_RAW ; returns 1 if invalid
  local raw=$1 l1 l2 rest
  raw=$(printf '%s' "$raw" | sed -e 's/[[:space:]]*$//')
  l1=$(printf '%s\n' "$raw" | sed -n 1p); l2=$(printf '%s\n' "$raw" | sed -n 2p); rest=$(printf '%s\n' "$raw" | sed -n '3,$p')
  [[ $l1 =~ ^\{\"verdict\":\"(approve|fix-first)\",\"scope\":\"(full|scoped|security)\"\}$ ]] || return 1
  VERDICT=${BASH_REMATCH[1]}; SCOPE=${BASH_REMATCH[2]}; FINDINGS_RAW=""
  if [ "$(printf '%s\n' "$raw" | wc -l | tr -d ' ')" -ge 2 ]; then
    [ "$l2" = "---FINDINGS---" ] || return 1
    [ "$VERDICT" = fix-first ] && FINDINGS_RAW=$rest
  fi
  return 0
}
# Findings are untrusted model output derived from untrusted PR text. Plain ASCII text only: no links, mentions, #refs, code fences,
# markdown/HTML punctuation, record-looking lines, control or unicode-format characters. Capped. Printed indented (markdown code block).
sanitize_findings() { # $1 raw -> stdout (may be empty)
  # Order matters: strip markup punctuation FIRST (so Review*-Record: sha*= becomes a plain record line), then drop record-looking
  # lines and lines holding a long token-like run. Non-ASCII (zero-width, fullwidth, ...) is removed by the first tr.
  printf '%s' "$1" | LC_ALL=C tr -cd '\n\040-\176' \
    | LC_ALL=C sed -E -e 's/[]@#`<>[()|*_~\\&]//g' \
        -e 's#[A-Za-z][A-Za-z0-9+.-]*://[^[:space:]]*#[link removed]#g' -e 's#(www\.|[A-Za-z0-9-]+\.(com|org|net|io|dev|app|ai|sh|co|me|ly|gg|xyz))[^[:space:]]*#[link removed]#g' \
        -e '/[Rr][Ee][Vv][Ii][Ee][Ww][^A-Za-z]{0,4}[Rr][Ee][Cc][Oo][Rr][Dd]/d' -e '/(sha|verdict|scope|reviewer)[^A-Za-z]{0,3}=/d' \
        -e '/[A-Za-z0-9._-]{24,}/d' -e 's/^[[:space:]]+//' -e '/^$/d' \
    | head -c 1500 | sed -e 's/^/    /'
}
post_findings() { # best effort, separate comment; never part of the record
  local txt body bf
  txt=$(sanitize_findings "$FINDINGS_RAW"); [ -n "$txt" ] || return 0
  body=$(printf 'Automated review findings (untrusted text), commit %s:\n\n%s\n' "${SHA:0:8}" "$txt")
  bf=$(mktemp "$TMPDIR/rb.XXXXXX"); jq -n --arg b "$body" '{body:$b}' >"$bf"
  api POST "/repos/$REPO/issues/$PR/comments" application/vnd.github+json "$bf" >/dev/null && log_event "findings-posted" || log_event "findings-post-failed"
  rm -f "$bf"
}
# RISKY_GATE_RE must stay byte-identical to RISKY_RE in scripts/review-record-eval.sh (a test enforces it). The extras below are
# additionally treated as security scope: tooling, scripts and the review machinery itself.
RISKY_GATE_RE='^(supabase/migrations/|\.github/|supabase/functions/|apps/web/src/app/security|scripts/|\.claude/|CLAUDE\.md$|SECURITY\.md$)|auth|billing|(^|/)middleware\.ts$|(^|/)(pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|bun\.lockb?)$|^"'
RISKY_EXTRA_RE='^(scripts/|supabase/|\.claude/|CLAUDE\.md$|SECURITY\.md$)|review-record|review-bot'
needs_security_scope() { # diff must be at least scope=security when any touched path (either side of a rename) matches
  # git quotes odd paths as "a/..." and may print " b/" inside names: test both sides, and the whole header line for the unanchored words
  local hdr; hdr=$(grep -E '^diff --git ' "$WORKDIR/pr.diff") || return 1
  printf '%s\n' "$hdr" | sed -E 's#^diff --git "?a/(.*)"? "?b/(.*)"?$#\1\n\2#' | grep -iEq "$RISKY_GATE_RE|$RISKY_EXTRA_RE" && return 0
  printf '%s\n' "$hdr" | grep -iEq 'auth|billing|review-record|review-bot' && return 0
  return 1
}

run_with_timeout() { # $1 secs $2 outfile ; rest: command. exit 124 on timeout. Runs in its OWN process group; timeout kills the group.
  # (Across the sudo boundary the signer cannot signal the runner's user, so reviewer-run enforces its own timeout too.)
  local secs=$1 out=$2; shift 2
  set -m
  "$@" >"$out" 2>/dev/null & local pid=$!
  set +m
  ( sleep "$secs"; kill -TERM -- "-$pid" 2>/dev/null; sleep 2; kill -KILL -- "-$pid" 2>/dev/null ) >/dev/null 2>&1 & local wd=$!
  local rc=0; wait "$pid" || rc=$?
  kill "$wd" 2>/dev/null; wait "$wd" 2>/dev/null || true
  kill -KILL -- "-$pid" 2>/dev/null || true     # strays left in the group
  [ "$rc" -lt 128 ] || rc=124
  return "$rc"
}

review_main() { # $1 = PR number (already validated)
  PR=$1; SHA=-; TOKEN=""; WORKDIR=""
  trap 'cleanup_workdir; release_all; revoke_token' EXIT
  [ -n "${HOME:-}" ] && [ "${HOME#/}" != "$HOME" ] || die 17 "HOME not set by the entry"
  # tools read config from HOME: refuse to run if the signer account has any (jq: ~/.jq ; curl: ~/.curlrc, ~/.netrc)
  local f; for f in .jq .curlrc .netrc _curlrc; do [ ! -e "$HOME/$f" ] || die 70 "unexpected $HOME/$f"; done
  export TMPDIR="$HOME/tmp"; secure_dir "$TMPDIR"     # not a symlink, owned by the signer, mode 700
  [ -f "$KEY_FILE" ] && [ ! -L "$KEY_FILE" ] && [ -r "$KEY_FILE" ] || die 17 "signing key missing, a symlink or unreadable"
  [ "$(stat -f '%u' "$KEY_FILE")" = "$(id -u)" ] && [ "$(stat -f '%Lp' "$KEY_FILE")" = "600" ] || die 17 "signing key must be owned by the signer, mode 600"
  init_state
  take_slot || die 75 "busy (global concurrency cap)"
  try_lock "$STATE_DIR/locks/pr-$PR" || die 75 "busy (this PR is already being reviewed)"
  mint_token
  read_pr; SHA=$HEAD
  log_event "start"

  local sd="$STATE_DIR/sha/$SHA" lk="$STATE_DIR/locks/sha-$SHA" n
  secure_dir "$sd"
  wait_lock "$lk" || die 75 "busy (sha lock)"
  read_state "$sd/posted"; [ -z "$RS" ] || die 10 "a record was already posted for this sha (replay refused)"
  if remote_record_exists "$SHA"; then die 10 "bot record for this sha already on the PR (replay refused)"; fi
  read_state "$sd/count"; n=${RS:-0}
  case "$n" in *[!0-9]*) die 17 "corrupt state";; esac
  [ "$n" -lt "$MAX_REVIEWS_PER_SHA" ] || die 13 "max $MAX_REVIEWS_PER_SHA reviews per sha reached"
  write_atomic "$sd/count" "$((n+1))"
  unlock "$lk"

  build_workdir "$SHA"
  local out="$WORKDIR.out" rc=0
  run_with_timeout "$REVIEW_TIMEOUT" "$out" run_runner "$WORKDIR" || rc=$?
  [ "$rc" -eq 0 ] || { rm -f "$out"; die 14 "reviewer failed (rc=$rc)"; }
  local raw; raw=$(head -c 4096 "$out"); rm -f "$out"
  # first line is "model: <exact model id the reviewer ran on>" (from the run's own usage record); it goes into reviewer=
  local mline; mline=$(printf '%s\n' "$raw" | sed -n 1p)
  [[ $mline =~ ^model:\ ([A-Za-z0-9._-]{1,64})$ ]] || die 14 "reviewer did not report a model id"
  MODEL_ID=${BASH_REMATCH[1]}; raw=$(printf '%s\n' "$raw" | sed '1d')
  parse_verdict "$raw" || die 14 "reviewer output is not exactly one verdict object"
  if [ "$VERDICT" = approve ] && needs_security_scope && [ "$SCOPE" != security ]; then
    die 16 "approve needs scope=security for this diff"
  fi

  wait_lock "$lk" || die 75 "busy (sha lock)"
  local base0=$BASE_SHA
  read_pr   # re-read right before posting
  [ "$HEAD" = "$SHA" ] && [ "$BASE_SHA" = "$base0" ] || die 12 "head moved during review (stale), refusing to post"
  read_state "$sd/posted"; [ -z "$RS" ] || die 10 "a record was already posted for this sha (replay refused)"
  read_state "$sd/verdict"; local prev=$RS
  if [ -n "$prev" ] && [ "$prev" != "$VERDICT" ]; then die 11 "verdict on this sha cannot be changed ($prev -> $VERDICT)"; fi
  if remote_record_exists "$SHA"; then die 10 "bot record for this sha already on the PR (replay refused)"; fi
  write_atomic "$sd/verdict" "$VERDICT"
  local line="Review-Record: sha=$SHA reviewer=$MODEL_ID scope=$SCOPE verdict=$VERDICT" bf
  bf=$(mktemp "$TMPDIR/rb.XXXXXX")
  jq -n --arg b "$line" '{body:$b}' >"$bf"
  if api POST "/repos/$REPO/issues/$PR/comments" application/vnd.github+json "$bf" >/dev/null; then
    rm -f "$bf"; write_atomic "$sd/posted" "$VERDICT"; log_event "posted" "verdict=$VERDICT scope=$SCOPE"
  else
    rm -f "$bf"; die 17 "post failed (http ${API_CODE:-?})"
  fi
  [ "$VERDICT" != fix-first ] || post_findings
  echo "posted: $line"
}
