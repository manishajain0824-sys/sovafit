#!/bin/bash
# Prints the sha256 manifest of the files that get installed. Run by the owner on the install dir (see runbook).
set -euo pipefail
cd "${1:?install dir}"
for f in review-pr config.prod.sh lib.sh reviewer-lib.sh reviewer-run autotrigger.sh autotrigger-lib.sh; do /usr/bin/shasum -a 256 "$f"; done
