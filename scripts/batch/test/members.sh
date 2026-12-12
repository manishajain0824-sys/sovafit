#!/usr/bin/env bash
# Tests for scripts/review-record-members.sh (strict Batch-Members parsing). Run: bash scripts/batch/test/members.sh
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); P=$(cd "$HERE/../.." && pwd)/review-record-members.sh
T=$(mktemp -d "${TMPDIR:-/tmp}/bm-test.XXXXXX"); trap 'rm -rf "$T"' EXIT
PASS=0; FAIL=0
A=$(printf 'a%.0s' {1..40}); B=$(printf 'b%.0s' {1..40})
# run <name> <expected-exit> <expected-stdout> <body>
run() {
  printf '%s' "$4" > "$T/body"; local out rc
  out=$(bash "$P" "$T/body" 2>/dev/null); rc=$?
  if [ "$rc" = "$2" ] && [ "$out" = "$3" ]; then PASS=$((PASS+1)); echo "  ok   $1"; else FAIL=$((FAIL+1)); echo "  FAIL $1 (rc=$rc out=$out)"; fi
}
run "no line: empty, ok" 0 "" $'Some text\nno members'
run "one member" 0 "1 $A" "Batch-Members: #1@$A"
run "two members, CRLF, surrounding text" 0 $'12 '"$A"$'\n34 '"$B" $'intro\r\nBatch-Members: #12@'"$A"' #34@'"$B"$'\r\nmore'
run "uppercase hex refused" 1 "" "Batch-Members: #1@$(tr a-f A-F <<<"$A")"
run "short sha refused" 1 "" "Batch-Members: #1@${A:0:39}"
run "long sha refused" 1 "" "Batch-Members: #1@${A}a"
run "branch name refused" 1 "" "Batch-Members: #1@main"
run "no hash refused" 1 "" "Batch-Members: 1@$A"
run "empty list refused" 1 "" "Batch-Members:"
run "shell metachars refused" 1 "" "Batch-Members: #1@$A;id"
run "command substitution refused" 1 "" "Batch-Members: #1@\$(id) #2@$B"
run "extra token refused" 1 "" "Batch-Members: #1@$A extra"
run "comma separated refused" 1 "" "Batch-Members: #1@$A,#2@$B"
run "duplicate PR refused" 1 "" "Batch-Members: #1@$A #1@$B"
run "two lines refused" 1 "" $'Batch-Members: #1@'"$A"$'\nBatch-Members: #2@'"$B"
run "leading-zero PR number refused" 1 "" "Batch-Members: #01@$A"
run "PR number 0 refused" 1 "" "Batch-Members: #0@$A"
# member-info: only an open member PR is carry-able
MI=$(cd "$HERE/../.." && pwd)/review-record-member-info.sh
mi() { local out rc; out=$(bash "$MI" "$2" "$3" "$4" "$5" 2>/dev/null); rc=$?
  if [ "$rc" = "$6" ] && [ "$out" = "$7" ]; then PASS=$((PASS+1)); echo "  ok   $1"; else FAIL=$((FAIL+1)); echo "  FAIL $1 (rc=$rc out=$out)"; fi; }
mi "open member accepted" "$A" open main "$A" 0 "$A main $A"
mi "closed member refused" "$A" closed main "$A" 1 ""
mi "merged member refused" "$A" merged main "$A" 1 ""
mi "bad current head refused" "$A" open main "zz" 1 ""
# the dependents filter used by the resolve job (taken from the workflow itself): a comment on member N re-runs the integration PR
YML=$(cd "$HERE/../../.." && pwd)/.github/workflows/review-record.yml
FILTER=$(sed -n "s/^ *deps_filter='\(.*\)'\$/\1/p" "$YML")
dep() { local out; out=$(printf '%s\n' "$3" | jq -r --arg n "$2" "$FILTER" | paste -sd' ' -)
  if [ -n "$FILTER" ] && [ "$out" = "$4" ]; then PASS=$((PASS+1)); echo "  ok   $1"; else FAIL=$((FAIL+1)); echo "  FAIL $1 (got '$out')"; fi; }
J1=$(jq -cn --arg b "x
Batch-Members: #12@$A #34@$B
y" '{number:50,body:$b}')
J2=$(jq -cn '{number:51,body:"no batch here #12@x"}')
J3=$(jq -cn --arg b "Batch-Members: #123@$A" '{number:52,body:$b}')
J4=$(jq -cn '{number:53,body:null}')
J5=$(jq -cn --arg b "> quoted Batch-Members: #12@$A" '{number:54,body:$b}')
ALL=$(printf '%s\n%s\n%s\n%s\n%s' "$J1" "$J2" "$J3" "$J4" "$J5")
dep "member 12 finds its integration PR" 12 "$ALL" "50"
dep "member 34 finds it too" 34 "$ALL" "50"
dep "12 does not match 123 prefix" 123 "$ALL" "52"
dep "unlisted PR finds nothing" 99 "$ALL" ""
nine=""; for i in 1 2 3 4 5 6 7 8 9; do nine="$nine #$i@$A"; done
eight=""; exp=""; for i in 1 2 3 4 5 6 7 8; do eight="$eight #$i@$A"; exp="$exp$i $A"$'\n'; done
run "eight members ok" 0 "${exp%$'\n'}" "Batch-Members:$eight"
run "nine members refused" 1 "" "Batch-Members:$nine"
run "line not at start ignored (quoted text)" 0 "" "> see Batch-Members: #1@$A"
bash "$P" >/dev/null 2>&1; [ $? = 2 ] && { PASS=$((PASS+1)); echo "  ok   usage"; } || { FAIL=$((FAIL+1)); echo "  FAIL usage"; }
echo "members tests: $PASS passed, $FAIL failed"; [ "$FAIL" = 0 ]
