#!/usr/bin/env bash
# Do not run Edge Function serve, test or deploy directly: use the pnpm wrappers
# (functions:serve, functions:test, functions:deploy) so this sync always runs first.
# The synced copy is git-ignored, so a fresh checkout or stale copy would otherwise break or ship old code.
# Edge Functions run in Docker with only supabase/functions mounted, so they cannot
# import packages/shared directly. Copy its source (no tests) into a git-ignored folder.
set -euo pipefail
# The real path (pwd -P): macOS cpio refuses to write through a symlink and still exits 0, so a checkout reached
# through one got an empty copy and "Synced".
root="$(cd "$(dirname "$0")/.." && pwd -P)"
src="$root/packages/shared/src"
dest="$root/supabase/functions/_shared/caltracker"
count() { find "$1" -name '*.ts' ! -name '*.test.ts' | wc -l | tr -d ' '; }
want="$(count "$src")"
[ "$want" -gt 0 ] || { echo "sync-functions-shared: no source files in $src" >&2; exit 1; }
rm -rf "$dest"
mkdir -p "$dest"
# cpio's own words (it also reports "N blocks" there) are shown only if the copy is not complete.
said="$(cd "$src" && find . -name '*.ts' ! -name '*.test.ts' -print0 | cpio -0pdm "$dest" 2>&1)" || { echo "$said" >&2; echo "sync-functions-shared: the copy failed" >&2; exit 1; }
# Never trust the copy tool's exit code alone: Edge Functions would start without this package (503) or ship old code.
got="$(count "$dest")"
[ "$got" = "$want" ] || { echo "$said" >&2; echo "sync-functions-shared: copied $got of $want files to $dest" >&2; exit 1; }
# Deno needs explicit extensions on relative imports; the source uses bundler-style ones.
find "$dest" -name '*.ts' -exec sed -i.bak -E "s#(from '\.{1,2}/[^']*)'#\1.ts'#; s#\.ts\.ts'#.ts'#" {} +
find "$dest" -name '*.bak' -delete
echo "Synced $got files: packages/shared/src -> supabase/functions/_shared/caltracker"
