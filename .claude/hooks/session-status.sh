#!/usr/bin/env bash
# SessionStart hook (main sessions only; startup and /clear; not after compaction, re-read the file then): prints the owner's single status file
# so a fresh session starts informed. Local file read only: no network, no git, never blocks. Absent file (cloud
# sessions, other machines) = no output. Capped at 4 KB so a bloated file cannot flood the context.
f="$HOME/sovafit-ops/STATUS.md"
[ -f "$f" ] && [ -r "$f" ] || exit 0   # regular file only (never block on a FIFO/device)
echo "Current Sovafit status (from ~/sovafit-ops/STATUS.md; update it with ~/sovafit-ops/bin/status-update.sh, never by hand-editing while another session may write):"
head -c 4096 "$f"
exit 0
