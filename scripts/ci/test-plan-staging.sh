#!/usr/bin/env bash
# Tests plan-staging.sh with a fake `gh` and a throwaway git repo. Run: bash scripts/ci/test-plan-staging.sh
set -u
here="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin" "$T/repo/scripts" && cp -R "$here" "$T/repo/scripts/ci"
cat > "$T/bin/gh" <<'G'
#!/usr/bin/env bash
# fake: prints the count of successful deploy/staging statuses for the sha in the URL (from $STAGED, space separated)
[ -n "${GH_FAIL:-}" ] && exit 1
for a in "$@"; do case "$a" in repos/*) sha="${a#*/commits/}"; sha="${sha%%/*}";; esac; done
case " $STAGED " in *" $sha "*) echo 1;; *) echo 0;; esac
G
chmod +x "$T/bin/gh"
cd "$T/repo" && git init -q . && git config user.email t@t && git config user.name t
commit() { mkdir -p "$(dirname "$1")"; echo "$RANDOM" > "$1"; git add -A; git commit -q -m "$1"; git rev-parse HEAD; }
base=$(commit README.md); A=$(commit apps/web/a.ts); B=$(commit docs/b.md); C=$(commit docs/c.md); D=$(commit apps/web/d.ts)
fail=0
t() { local name="$1" sha="$2" staged="$3" want="$4" got
  got="$(PATH="$T/bin:$PATH" STAGED="$staged" GH_FAIL="${5:-}" GITHUB_REPOSITORY=o/r bash scripts/ci/plan-staging.sh "$sha")"
  if [ "$got" = "$want" ]; then echo "ok   $name"; else echo "FAIL $name: got [$got] want [$want]"; fail=1; fi; }
t "docs after staged code: skip"                     "$B" "$A"      "deploy=false"
t "docs after UNdeployed code: deploys (A not lost)" "$B" "$base"   "deploy=true"
t "second docs commit, A still undeployed"           "$C" "$base"   "deploy=true"
t "second docs commit, A staged"                     "$C" "$A"      "deploy=false"
t "code commit always deploys"                       "$D" "$A $C"   "deploy=true"
t "no staged commit in history: deploy"              "$B" ""        "deploy=true"
t "unknown sha (not in checkout): deploy" "0000000000000000000000000000000000000001" "$A" "deploy=true"
t "API error: deploy"                                "$B" "$A"      "deploy=true" 1
exit $fail
