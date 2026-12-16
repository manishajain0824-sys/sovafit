# Visual (screenshot) regression tests

Screenshots of the key screens, compared pixel by pixel with committed pictures ("baselines") on every pull request.
They catch the layout breaking where no functional test looks: a button pushed off an iPhone screen, a font that
stopped loading, a calendar cell that grew.

## What is covered

About 60 pictures (55 coach and public site, 7 admin), at four sizes: iPhone (390 x 844), iPad portrait (768 x 1024), iPad landscape (1024 x 768) and
desktop (1440 x 900). Sign-in, Home, calendar month, the session logger and Pricing are taken at all four; the rest at
two or three.

| Site | Screens | Spec |
| --- | --- | --- |
| Coach site, signed out | sign-in, forgot password, two-step set-up (QR step) | `apps/web/e2e/visual/auth.visual.ts` |
| Coach site, signed in | Home, Clients, a client's Overview, calendar month, workout builder, program builder, session logger, Messages, Profile | `apps/web/e2e/visual/coach.visual.ts` |
| Public site (preview cookie) | home, Features, Pricing | `apps/web/e2e/visual/public-site.visual.ts` |
| Admin site | sign-in, Coaches, Billing log | `apps/admin/e2e/visual/admin.visual.ts` |

Baselines live next to the specs in `e2e/visual/__screenshots__/`.

## How they stay the same from run to run

- **One browser everywhere.** The browser always runs inside the official Playwright Docker image
  (`mcr.microsoft.com/playwright:v<version>-noble`, pinned by digest, the exact `@playwright/test` version of `apps/web/package.json`,
  as `linux/amd64`). `scripts/visual-tests.sh` starts it; the tests connect to it, and its `localhost` traffic comes
  back to your machine. A Mac, a Linux laptop and CI therefore render the same pixels. The configs refuse to run
  without it, so nobody can commit pictures drawn by macOS.
- **Made-up data of its own.** `visual.setup.ts` deletes and re-creates the "Harbor Strength" workspace (coach Maya
  Ortiz, clients Ana Silva, Ben Okafor, Chloe Park, Dev Rao) with fixed workouts, logs and messages, plus a second
  "Harbor Strength Studio" (coach Sam Reyes) for the screens that change data when opened: the live logger starts a
  session (one client per screen size) and Messages marks its thread read. Kept apart, those never show up on the
  other pictures. Nothing on screen is real.
- **A frozen browser clock.** The browser believes it is Wednesday 19 November 2025, 10:00 UTC, and the seeded data
  is around that date. The server keeps the real time (sign-in security compares times with the database's), so the
  data is a year back on purpose: the server's own "last 14 days" style windows never reach it, whatever today is,
  and those parts always show the same quiet state (Home's "Today" and the Clients list's recent activity stay empty;
  seeding around the real date instead would move the calendar and weekday layout every day). Sign-in screens keep the real clock: the Cloudflare check never
  passes with the browser a year behind (they show no dates).
- **Stillness.** Animations and the text caret are off, reduced motion is on, and each picture waits for fonts, images
  and network quiet. Anything that changes by itself is masked (a pink box in the picture): the Cloudflare check,
  every `<time>` (on the admin site also given fixed text first, so real sign-up dates can't move the table's
  columns), the footer's "© year", the QR code and its secret, and admin table cells that count days.
- **Tolerance.** A picture passes when at most 1% of its pixels differ (`maxDiffPixelRatio: 0.01`).

## Running them

Needs Docker (Docker Desktop on a Mac) and the local Supabase stack (`pnpm db:start`).

```bash
pnpm test:visual                      # compare with the baselines
pnpm test:visual -- -g "pricing"      # only some (any playwright test argument)
pnpm test:visual:update               # write new baselines
VISUAL_RESET_DB=1 pnpm test:visual    # reset the local database first (the admin Coaches list lists every coach)
```

The script builds both apps (the pictures are of the production build; `VISUAL_SKIP_BUILD=1` reuses the last build),
runs them on ports 3350 and 3450, and on a Mac takes the shared `/tmp/sovafit-heavy.lock` and
`/tmp/sovafit-localdb.lock` locks. The admin pictures expect a freshly reset database plus the web run before them,
as in CI: run the full `pnpm test:visual` with `VISUAL_RESET_DB=1` when they matter.

## In CI

The `visual regression` job in `.github/workflows/e2e.yml` runs on every pull request with the rest of the e2e
suite, on its own Supabase stack, and the `e2e` check fails when it fails. When a picture differs, the job uploads
the `visual-diffs` artifact: for each failed picture the expected one, the actual one and a diff with the changed
pixels in red. Only pictures of made-up data go in it; no traces or cookies.

## A picture failed: review it

1. Open the failed run, download `visual-diffs`, and look at `*-diff.png` next to `*-actual.png` and
   `*-expected.png`. Locally, `apps/web/playwright-visual-report/index.html` shows the same with a slider.
2. Decide:
   - **Not meant** (a regression): fix the code. The baseline stays.
   - **Meant** (you changed that screen on purpose): accept the change by updating the baselines, below.
   - **Flaky** (something on screen moves by itself): mask it (`data-visual-mask` on the element, or a `mask` in the
     spec) rather than raising the tolerance.

## Accepting an intentional change

1. On your branch: `VISUAL_RESET_DB=1 pnpm test:visual:update` (all), or add `-- -g "<screen>"` for only some.
2. Look at every changed picture before committing: `git status` lists them, and GitHub's pull request diff shows
   old and new side by side (swipe and onion-skin views). Only the screens you meant to change should differ.
3. Commit the pictures with the change that caused them, so the reviewer sees both together.
4. Push; the `visual regression` job compares against the new baselines.

A new screen: add it to the spec, run the update for it, check the new picture and commit it.

## Building baselines on GitHub (no Docker Mac)

Actions -> **Visual baselines** -> Run workflow, choosing your branch (it refuses `main`). It runs the same pinned browser
image and CI stack as the `visual regression` job, writes new baselines (`pnpm test:visual:update`) and uploads them as the
`visual-baselines` artifact (7 days): `baselines.tgz` (all pictures, repo-relative paths) and `CHANGED.txt` (the pictures
that differ from the branch). It never commits or pushes. Then:

```bash
gh run download <run-id> -n visual-baselines -D /tmp/vb && tar -xzf /tmp/vb/baselines.tgz   # from the repo root, on your branch
git status                                                                                  # only the screens you meant to change
```

Review every changed picture, commit them with the change, push. Same rules as "Accepting an intentional change".

## Upgrading Playwright

The Docker image is pinned by its linux/amd64 digest in `scripts/visual-tests.sh` (`pinned_version`,
`pinned_digest`); the script stops when `@playwright/test` in `apps/web/package.json` no longer matches. After the
upgrade, look up the new digest with `docker buildx imagetools inspect mcr.microsoft.com/playwright:v<new>-noble`
(the linux/amd64 line), put both in the script, then run `VISUAL_RESET_DB=1 pnpm test:visual:update`, check the pictures and commit them with the
upgrade.
