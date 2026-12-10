#!/usr/bin/env bash
# Strict parser for the `Batch-Members:` line of an integration PR body (rule 3 in review-record-eval.sh).
#   scripts/review-record-members.sh <body-file>
# The body is untrusted text, read from a FILE and never interpolated into a shell command. Output, one line per member:
#   "<pr-number> <40-hex-sha>"
# Exit 0 with no output: the body has no `Batch-Members:` line (not a batch PR).
# Exit 1 (message on stderr): anything else that is not exactly one line of 1 to 8 distinct `#<N>@<40 lowercase hex>`
#   tokens separated by single spaces. The caller fails closed.
set -euo pipefail
[ $# -eq 1 ] && [ -f "$1" ] || { echo "usage: $0 <body-file>" >&2; exit 2; }
MAX=8
body=$(tr -d '\r' < "$1")
count=$(grep -c '^[[:space:]]*Batch-Members:' <<<"$body" || true)
[ "$count" -gt 0 ] || exit 0
[ "$count" -eq 1 ] || { echo "more than one Batch-Members line" >&2; exit 1; }
line=$(grep '^[[:space:]]*Batch-Members:' <<<"$body")
re='^Batch-Members:( #[1-9][0-9]{0,6}@[0-9a-f]{40}){1,'"$MAX"'} ?$'
[[ $line =~ $re ]] || { echo "Batch-Members line is malformed (want 1-$MAX of '#N@<40-hex>')" >&2; exit 1; }
out=""
seen=" "
for tok in ${line#Batch-Members:}; do
  n=${tok#\#}; n=${n%%@*}; sha=${tok##*@}
  case "$seen" in *" $n "*) echo "PR #$n listed twice" >&2; exit 1 ;; esac
  seen="$seen$n "
  out="$out$n $sha"$'\n'
done
printf '%s' "$out"
