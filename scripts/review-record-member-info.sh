#!/usr/bin/env bash
# One members-file line for a batch member, or a refusal (rule 3 in review-record-eval.sh).
#   scripts/review-record-member-info.sh <claimed-sha> <state> <base-branch> <current-head-sha>
# state/base/head come from the API call for the member PR. Prints "<claimed-sha> <base> <current-head>".
# Only an OPEN member PR can be carried: a closed or merged one is refused (fail closed; the batch is rebuilt).
set -euo pipefail
[ $# -eq 4 ] || { echo "usage: $0 <claimed-sha> <state> <base> <head>" >&2; exit 2; }
sha=$1 state=$2 base=$3 head=$4
[[ $sha =~ ^[0-9a-f]{40}$ && $head =~ ^[0-9a-f]{40}$ ]] || { echo "bad sha" >&2; exit 1; }
[ "$state" = open ] || { echo "member PR is $state, not open" >&2; exit 1; }
[[ $base =~ ^[A-Za-z0-9._/-]+$ ]] || { echo "bad base name" >&2; exit 1; }
echo "$sha $base $head"
