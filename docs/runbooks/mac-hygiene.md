# Mac hygiene for parallel agents

The dev Mac (16 GB RAM, 10 cores) runs several agents at once, each in its own git worktree. Two scripts keep it
usable.

- `scripts/mac-hygiene.sh` (run at session start and after merges; `--dry-run` only lists): removes worktrees whose
  PR is merged or closed **and** that have no uncommitted or untracked changes (`git worktree remove --force`). It
  skips locked worktrees and any worktree whose git-ignored `.env*` files (also inside ignored folders) are not
  identical copies of the main
  checkout's (the `.worktreeinclude` copy of `supabase/functions/.env` is fine), printing why. It prunes stale
  worktree entries, deletes Xcode DerivedData folders older than 2 days and prints
  free disk. It never touches the main checkout, the worktree it runs from, or worktrees without a PR.
- `scripts/heavy-guard.sh`: agents call it before heavy work (e2e runs, iOS builds, starting another agent):
  `scripts/heavy-guard.sh && <heavy command>`. It exits 1 when free disk is under 8 GB (`HEAVY_GUARD_MIN_GB`
  overrides) or the 1-minute load average is above 2 x CPU cores.

Full e2e runs belong in CI; locally run only the spec you changed.
