# Baseline vs now (generated 2026-12-09 with scripts/metrics/report.sh)

Windows: **Before** = 2026-11-24..2026-12-07 (14 days before Dec 8). **Last 14 days** = 2026-11-26..2026-12-09. **Post Dec 8** = 2026-12-08..2026-12-09 (2 days only).
The "last 14 days" window overlaps "before" by 12 days, so it is not a clean comparison; the Dec 8-9 column is clean but small.

| Metric | Before | Last 14 days | Post Dec 8 (2 days) |
|---|---|---|---|
| Merged PRs | 204 | 240 | 36 |
| PR turnaround created->merged, median (h) | 0.99 | 1.02 | 1.64 |
| PR turnaround created->merged, p90 (h) | 4.84 | 5.01 | 5.64 |
| PR turnaround first review->merged, median (h) | 1.81 (n=7) | 1.81 (n=7) | n/a (no PR reviews) |
| CI duration median / p90 (min) | 15.6 / 26.3 (n=688) | 15.5 / 25.5 (n=858) | 14.9 / 22.8 (n=170) |
| CI runs per merged PR | 3.11 | 3.08 | 2.94 |
| db job skipped or <20 s (fraction) | 0.42 | 0.33 | 0.31 |
| e2e job skipped or <20 s (fraction) | 0.01 | 0.04 | 0.22 |
| Branch-update merge commits per PR | 0.64 | 0.64 | 0.67 |
| Staging deploys per day | 11.57 | 13.79 | 15.5 |

## Caveats
- Baseline reproduction is approximate: CI median 15.6 min vs the quoted 16.4 min; PR turnaround median 0.99 h vs the quoted 1.4 h (different window and definition; here created->merged, all merged PRs including bot/batch PRs).
- db/e2e skip fractions come from a sample of about 110 (before), 114 (last 14 days) and 45 (post) runs (every k-th run; `--jobs-sample`), so expect a few points of noise.
- First review->merged is rare (few PRs get GitHub reviews; review records are PR comments), so n is tiny.
- "CI runs per merged PR" counts `pull_request` runs on the head branches of PRs merged in the window, fetched from 14 days earlier; PRs that were merged without a branch run lower the average.
- Two days after the change is too little data to call a win or a loss; re-run `compare.sh` in about two weeks with a clean after-window.
