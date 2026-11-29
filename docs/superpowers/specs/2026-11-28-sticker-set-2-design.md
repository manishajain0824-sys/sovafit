# Sticker set 2 — design

Date: 2026-11-28 · Status: approved scope from the product owner, ships **switched off** · Builds on PR #20 (one sticker
per workout), which must merge first.

## Permanent rules (product owner)
- Stickers are only given when a workout is logged (an award of a finished workout). Nothing is granted on its own.
- **At most one sticker per workout, always** (PR #20's rule): a bonus sticker takes the place of the ladder animal.
- Extra stickers a workout earns wait in the bonus queue (`award_bonus_queue`) and come one per later workout.

Everything below is pure logic in `packages/shared` (TDD), called by `award-workout`. Nothing in the apps decides what
is earned.

## The seven groups

| # | Group | Kind (code) | Stickers (keys from the round 2 art pack) | Earned | Repeats |
|---|---|---|---|---|---|
| 1 | Light animals | `ladder`, tier `light` | hummingbird, mouse, frog, squirrel, hedgehog | the workout's ladder sticker when the volume reaches no animal | like any ladder animal (×N, shiny) |
| 2 | Workout milestones | `milestone` | red-fox 5, wolf 20, brown-bear 40, giant-tortoise 125, harpy-eagle 250, simurgh 750 (gold) | the workout that makes the count | once |
| 3 | Personal bests | `pr` | bull 1st, ram 20th, golden-mammoth 75th (gold) | the workout in which the PR count crosses | once |
| 4 | Firsts | `first` | waterfall (drop set), otter-pair (superset), oxpecker-and-rhino (coach-logged session), sova (night session) | a workout that uses it | once |
| 5 | Seasonal | `seasonal` | new-year-fireworks, lunar-new-year-lantern, halloween-bat, diwali-diya, thanksgiving-turkey, winter-solstice-snowman | a workout finished in the window | once per year |
| 6 | Landmarks after week 52 | `landmark` | gateway-of-india 60, hawa-mahal 68, qutub-minar 78, grand-canyon 88, old-faithful 96, gateway-arch 104 | the streak week, like today's landmarks | like today's landmarks |
| 7 | Sova owl | `first` (see 4) | sova | first workout started from 9 pm local | once |

### 1. Light animals: the measure is **completed sets**
When a workout's volume reaches no volume animal (under the Rabbit, 2 kg; under the Microraptor, 1 kg, once dinosaurs
are on) — bodyweight, mobility, rehab, cardio, timed holds — its ladder sticker is a light animal picked by completed
sets instead: **Hummingbird 1+, Mouse 3+, Frog 6+, Squirrel 10+, Hedgehog 15+** (ordered by the art pack's weights,
4 g, 20 g, 50 g, 0.5 kg, 0.8 kg: those set their order in the Zoo book, never the pick). A 0 kg workout always gets one
(it has at least 1 set).
The pick is the ladder's own rule (new ones first at random, seeded by the log id; then the one awarded longest ago).

Why completed sets, not duration:
- Every finished workout has at least one completed set (the log schema refuses to finish without one), so the
  Hummingbird at 1 set means **every logged workout earns an animal**.
- Sets are what the client actually did and ticks themselves, for every kind of exercise (reps, holds, distance,
  bodyweight). Duration isn't: a log left open runs until the 3-hour auto-finish, and a coach-logged session's length
  is the coach's clock. Sets are already the measure of a "qualifying" workout (5+).
- It keeps one number per workout, so the card can say "12 sets · Squirrel" instead of a weight multiple.

Stored award: the ladder entry is the usual `{ key, multiple, isNew, count, shiny }` with `multiple: 1` and a new
optional `sets` (the completed sets). A light animal is kept forever like any ladder animal (a correction that adds
weight keeps it). The volume ladder never offers light animals and the "as much as 23 elephants" lines ignore them
(they have no weight).

### 2. Workout milestones become stickers (the celebration stays)
Milestones today are celebrations ("Workout #10") at 1, 10, 50, 100 that take the workout's bonus turn but are not
stickers. With set 2 on, the sticker counts are added: **5, 20, 40, 125, 250, 750**, and each **carries its sticker**:
one bonus `{ kind: 'milestone', key: 'red-fox', value: 5 }`. The summary still says "Workout #5", and the sticker
replaces the animal (it is a sticker now). #1, #10, #50 and #100 stay celebrations with the animal.

Why these counts: rare finds already sit at 10, 25 and 50 workouts and Legends at 75, 100, 150, 200, 300 and 500. A
sticker at the same count would make two stickers due on one workout, so one would always wait a workout and the
moment would split. The new counts fill the gaps instead (5 is the first early reward; 750 is the long goal after
Cerberus at 500). Earned only by the workout
that reaches the count (not for history already past it), and only if not owned. Existing clients far past a count
keep their rare finds and Legends for those totals; they don't get a backlog that would eat many animals in a row.

### 3. PR stickers
Bull at the 1st personal best, Ram at the 20th, Golden mammoth (gold) at the 75th: earned by the workout in which
`prCount` goes from below the number to at or above it (one workout can jump 18 → 21). Once. The counts avoid the
Fennec fox (5) and Snowy owl (25) rare finds and the Minotaur, Griffin and Manticore Legends (10, 50, 100). A jump over
several (9 → 20) can still earn a Legend and a PR sticker together: one is given, the other waits.

### 4. Firsts
- **Waterfall:** a completed drop set (`setType: 'drop'`).
- **Otter pair:** a superset block in which at least two exercises have a completed set (the superset was really done).
- **Oxpecker & Rhino:** a workout the coach logged in an in-person session (`workout_logs.logged_by` is not the client
  when it is awarded; new `log.coach_logged` in `award_inputs`).
- **Sova:** see 7.
Earned by a workout that does it while the client doesn't own it (so the first time after the set is switched on).

### 5. Seasonal: windows (client's local date of the finish time, inclusive)
| Sticker | Window | Season year |
|---|---|---|
| new-year-fireworks | Dec 29 – Jan 4 | the January's year |
| lunar-new-year-lantern | Lunar New Year −3 … +3 days | calendar year |
| halloween-bat | Oct 25 – Oct 31 | calendar year |
| diwali-diya | Diwali (Lakshmi Puja) −3 … +3 days | calendar year |
| thanksgiving-turkey | US Thanksgiving (4th Thursday of November) −3 … +3 (Mon–Sun) | calendar year |
| winter-solstice-snowman | Dec 18 – Dec 24 | calendar year |

Seven-day windows so a client who trains 2–3 times a week normally hits them. Movable dates come from a small table
(`SEASON_DATES`, 2026–2031; Diwali 8 Nov 2026, 29 Oct 2027, 17 Oct 2028, 5 Nov 2029, 26 Oct 2030, 14 Nov 2031; Lunar
New Year 17 Feb 2026, 6 Feb 2027, 26 Jan 2028, 13 Feb 2029, 3 Feb 2030, 23 Jan 2031). Thanksgiving is computed (4th
Thursday) and tested against the same years. A year missing from the table simply has no window (extend the table
before 2032).

**Once per year:** the bonus carries its season year (`value: 2027`). It is earned when the client has neither
been given that sticker for that year (stored award `seasonYear`) nor has it waiting in the queue for that year.
`award_inputs` sends `season_awards` (key and year of every stored seasonal award). Diwali 2027 overlaps Halloween:
one comes with the workout, the other with the next.

### 6. Landmarks after week 52
The journey continues: Gateway of India 60, Hawa Mahal 68, Qutub Minar 78, Grand Canyon 88, Old Faithful 96,
Gateway Arch 104 (the art pack's weeks: about every two months, ending at two years). Old Faithful and the Gateway Arch
replace Mount Rushmore (real faces) and the Space Needle (trademark). Same rules as today's landmarks (kind `landmark`, earned when
the streak moves up to that week). The Zoo book's journey shows them once the set is on.

### 7. Sova owl vs the Jackalope
The Jackalope Legend is 10 *qualifying* workouts started from 9 pm. The Sova is the **first** workout started from
9 pm local (any finished workout, no 5-set minimum), once: the night-time "first" that introduces the night owl
(and the app's name), with the Jackalope as the long goal. Same hour rule (21:00–23:59, start time, client zone), so
the two never disagree on what "late" means. It sits with the Firsts in priority.

## Bonus priority (pickBonus)
**milestone > seasonal > PR > Legend > first > landmark > rare find > drop.** A tie goes to the oldest, as today.
- **Milestone** first: the count is the moment ("Workout #25") and is shown only on that workout's summary.
- **Seasonal** next: it means most inside its short window; given later it arrives after the holiday.
- **PR** next: like the milestone, it is about this workout ("your first personal best").
- **Legend** before the smaller Firsts, as today Legends come before landmarks; then **first**, **landmark**,
  **rare find**, and the **drop** is only rolled when nothing else is due (never queued).
One sticker per workout stays strict: the chosen bonus (any kind with a sticker) takes the place of the animal; a
milestone without a sticker (#1, or set 2 off) still comes with the animal.

### Corrections of older awards (decided 2026-11-28, review of PR #25)
A coach correction or re-finish after set 2 is switched on may give a light animal to a workout awarded **before**
(set 2 off) that got nothing because it was too light. This is accepted, not a bug: it is the existing rule that a
workout with no animal gets one when a correction makes it reach one (collection.md, "kept forever"), and the light
animals are simply a new rung below the Rabbit. It happens **once** (the stored ladder animal is then kept forever)
and **respects one sticker per workout**: an award whose bonus sticker took the animal's place never gets one, and an
old-rule award (before `one_sticker_from`) only had room for its animal anyway. The
queue is untouched (shared test "backfills a light animal on an old award").

## Re-earning
- Light animals, landmarks: like today (×N).
- Milestones, PRs, firsts (incl. Sova): once — owned stops a repeat; a waiting one is never queued twice.
- Seasonal: once per season year.

## Gate: `app_config.sticker_set2_min_build` (null = off)
Phones without the art crash on an unknown key. Like `new_stickers_min_build`, the set is only granted while
`ios_min_build >= sticker_set2_min_build`; **null keeps it off** (it ships null; set it to the first build with the art
once that build is the minimum). `sticker_set2_on()` → `award_inputs.sticker_set2` → `planAward({ stickerSet2 })`.
While off: no light animal, milestone keys are null and the milestone list is today's, no PR/first/seasonal sticker,
the journey ends at week 52, and set-2 bonuses already waiting stay in the queue (not lost). The catalogue entries
exist (`set: 2`; art in the apps since the set-2 art PR, emoji kept as the fallback) but the shared `stickerSet2On`, `collectionSize(newStickers, set2)`, the Zoo
book and the journey leave them out until it is on (owned ones always show).

## Stored award shape (backward compatible)
Only new optional keys: `specials?: string[]` (the milestone, PR, first or seasonal sticker given: one at most),
`seasonYear?: number` (with a seasonal), `ladder.sets?: number` (a light animal). New landmarks go in `landmarks`,
light animals in `ladder`. Old awards read unchanged; `award_has_bonus_sticker` and `award_bonus_sticker_key` count
`specials`.

## Database (migration 20261128130000, newer than main and PR #20's 20261128120000)
- `app_config.sticker_set2_min_build` (null) and `sticker_set2_on()`.
- `award_bonus_queue`: kinds `pr`, `first`, `seasonal`; a milestone may carry a sticker key; a seasonal carries its year.
- `award_inputs`: adds `sticker_set2`, `log.coach_logged`, `season_awards`; completed sets, drop sets, supersets and
  the start time already come with the log tree.
- `award_has_bonus_sticker`, `award_bonus_sticker_key` count `specials`; `apply_award` unchanged otherwise.
- pgTAP for the gate, the queue constraints, the new inputs and the helpers.

## Frames: no pink
The rare-find frame was described as "pink edge" in `collection.md`. In the apps that colour is the `pink` token, which
already resolves to the theme's blue info tint (design tokens: no pink, a PO rule), so nothing pink is drawn; the
doc now says blue. Set 2's milestone, PR and first stickers use the same rare-style frame; the gold ones (Simurgh,
Golden mammoth) use the Legend gold ring and pill.
