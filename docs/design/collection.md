# CalTracker Sticker Collection

The source of truth for the collection. The product spec (Section 6) defines the rules, and this file holds the content. Weights are rounded typical adult weights, chosen to be memorable rather than precise.

## Tiers at a glance
| Tier | Count | How it's earned | Frame in app |
|---|---|---|---|
| Common | 10 | Workout volume reaches the animal (ladder) | White die-cut ring |
| Exotic | 20 | Workout volume reaches the animal (ladder) | White ring + lime edge |
| Dinosaur | 21 | Workout volume reaches the dinosaur (same ladder) | White ring + copper "DINO" tag |
| Legend | 23 | Big milestone (see §6) | Gold ring + gold "LEGEND" tag |
| Rare find | 10 | Specific achievement | White ring + blue edge + "RARE" tag (no pink: PO rule) |
| Ultra-rare | 3 | 1-in-100 random drop per qualifying workout (1-in-200 under the one-sticker rule, once switched on) | Gold edge + sparkle + "ULTRA-RARE" tag |
| Shiny | any ladder animal or dinosaur | 1-in-20 roll each time a workout earns its ladder sticker | Animated holographic foil overlay |

## One sticker per workout
Product owner decision, 2026-11-28 (ships switched off, see "Switching it on"). **Under this rule a finished workout gives at most one sticker:** its ladder animal (or dinosaur), or a bonus sticker in its place. A bonus sticker is a Legend, a streak landmark, a rare find or a random drop, earned by this workout or waiting in the queue from an earlier one. When one is due it **replaces the animal** for that workout; any others wait and come one per later workout, in the order **Legend, landmark, rare find, drop** (oldest first on a tie). With nothing due, the workout gets its animal as usual. Workout-count milestones ("Workout #10") are not stickers: they come with the animal, but they still take the workout's bonus turn, so a waiting sticker comes with the next one.

- **Skipped animals:** an animal a workout did not get is not awarded and does not count as owned or as "already awarded" for the ladder. The next workout picks from the ladder exactly as if the skipped one had no animal, so the run of new animals neither jumps ahead nor goes back. Shiny rolls only happen for an animal that is given.
- **Corrections keep what was given:** a coach correction or a re-finished workout keeps its one sticker. A workout whose bonus replaced its animal never gets that animal later; one that had nothing (too light) may still get its animal when corrected up to reach one.
- **Past workouts keep everything:** the rule applies to workouts finished at or after `app_config.one_sticker_from`. Workouts finished before it keep the old rule (the animal plus at most one bonus), including when they are awarded late by the catch-up job or corrected by the coach, so nobody loses a sticker. Each award given under the rule is marked (`oneSticker: true`), and a correction or re-finish follows that mark, never the cutoff as it is now, so moving or clearing the cutoff can never give back a skipped animal.
- **Switching it on:** it ships **off** (`one_sticker_from` null), because build 15 and older would still show their own animal preview on the reveal. It only takes effect once `app_config.ios_min_build` is at least `app_config.one_sticker_min_build` (16, the first build with the reveal fix), so older phones are already on the "update the app" screen. Then switch it on with `update public.app_config set one_sticker_from = now();` — always `now()`, never a past time. Setting it back to null switches it off for workouts finished from then on.
- **Drops are rarer under the rule:** since a drop then costs the workout its animal, the chance halves from 1-in-100 to 1-in-200 per qualifying workout. Until the rule is switched on it stays 1-in-100.

## 1. Weight ladder (Common + Exotic) — 30 animals
After each workout (unless a bonus sticker takes its place, see "One sticker per workout"), the badge shows one ladder animal and how many of it the workout volume equals ("You lifted 2.1 rhinos!", "≈ 1,500 rabbits"). Which animal (product owner decision, 2026-11-06: new animals first, so clients collect the light ones too):

1. **Eligible:** every ladder animal whose weight ≤ the workout's volume.
2. **New first:** among the eligible animals the client hasn't been awarded yet, one at random.
3. **Repeats:** if the client already has every eligible animal, the one they were awarded longest ago (lighter first on a tie).
4. **The card** shows that animal and the volume ÷ its weight: one decimal under 10, whole numbers from 10 up, thousands grouped.

How it stays fair and stable:
- "Already awarded" means the animals of the client's awards (with that coach) for workouts finished **before** this one, by finish time and then log id. Later workouts never change an earlier one's animal.
- The random choice is seeded by the workout's log id, never `Math.random`, so working the same workout out again gives the same animal. The phone's instant preview uses the same rule, log id and history, so it shows what the server will award.
- **One animal per workout, kept forever** (product owner decision, 2026-11-07). A coach correction, or a reopened and re-finished workout, keeps the animal already awarded even if the corrected volume falls below its weight; only its multiple changes, and it may go under 1 ("≈ 0.8 Horses"). No sticker is added or taken away. Only a workout that had no animal and is corrected up to reach one gets one, picked by the same rule (never shiny: corrections never roll). The database enforces this: each award records the one animal granted for its log and refuses to change it.
- Timestamps from the database (microseconds, "+00:00") are normalised before they are compared, so the phone and the server order the history the same way.
- The rule lives in `packages/shared` (`pickLadderAnimal`). Rare finds, drops, landmarks, shiny rolls and the qualifying rule are unchanged.

| # | Animal | Weight (kg) | Tier |
|---|---|---|---|
| 1 | Rabbit | 2 | Common |
| 2 | Cat | 4 | Common |
| 3 | Red panda | 5 | Exotic |
| 4 | Koala | 9 | Exotic |
| 5 | Corgi | 12 | Common |
| 6 | Emperor penguin | 30 | Exotic |
| 7 | Golden retriever | 32 | Common |
| 8 | Snow leopard | 45 | Exotic |
| 9 | Capybara | 55 | Exotic |
| 10 | Goat | 65 | Common |
| 11 | Sheep | 80 | Common |
| 12 | Kangaroo | 85 | Exotic |
| 13 | Giant panda | 110 | Exotic |
| 14 | Pig | 150 | Common |
| 15 | Gorilla | 170 | Exotic |
| 16 | Lion | 190 | Exotic |
| 17 | Polar bear | 450 | Exotic |
| 18 | Horse | 500 | Common |
| 19 | Moose | 550 | Exotic |
| 20 | Cow | 700 | Common |
| 21 | Bison | 900 | Exotic |
| 22 | Walrus | 1,000 | Exotic |
| 23 | Giraffe | 1,200 | Exotic |
| 24 | Hippo | 1,500 | Exotic |
| 25 | Rhino | 2,300 | Exotic |
| 26 | Elephant | 4,000 | Common |
| 27 | Orca | 6,000 | Exotic |
| 28 | Whale shark | 19,000 | Exotic |
| 29 | Humpback whale | 30,000 | Exotic |
| 30 | Blue whale | 150,000 | Exotic |

### Dinosaurs on the ladder (product owner, 2026-11-24) — 21
The dinosaurs (and a few other prehistoric animals) join the same ladder at real, rounded weights. Everything above applies to them unchanged: **a workout's ladder sticker is one animal or one dinosaur** (fixed forever; a bonus sticker may take its place, see "One sticker per workout"), new ones first, picked at random seeded by the log id, kept forever, shiny rolls the same. In the code they are ladder stickers with `tier: 'dino'`; the Zoo book shows them in their own **Dinosaurs** section (lightest first, with a copper DINO tag and their own shiny count), and the Animals section keeps its 30. The monthly and lifetime comparison lines ("about as much as 23 elephants") stay animals only.

| Dinosaur | Weight (kg) | Dinosaur | Weight (kg) |
|---|---|---|---|
| Microraptor | 1 | Stegosaurus | 5,000 |
| Compsognathus | 3 | Ankylosaurus | 5,500 |
| Velociraptor | 15 | Triceratops | 6,000 |
| Pteranodon | 25 | Woolly mammoth | 6,500 |
| Oviraptor | 35 | Spinosaurus | 7,500 |
| Dilophosaurus | 400 | T. rex | 8,000 |
| Pachycephalosaurus | 450 | Mosasaurus | 14,000 |
| Allosaurus | 2,000 | Diplodocus | 15,000 |
| Parasaurolophus | 2,500 | Brachiosaurus | 40,000 |
| Iguanodon | 3,000 | Megalodon | 50,000 |
| | | Argentinosaurus | 70,000 |

Typical strength sessions land between 2,000 and 15,000 kg, so the 1,000–19,000 kg band has the most variety. The biggest whales are long-term goals for lifetime and monthly totals.

## 2. Rare finds (achievement-based) — 10 animals
| Animal | Requirement |
|---|---|
| Axolotl | 10 completed workouts |
| Quokka | 4-week streak |
| Fennec fox | 5 personal bests |
| Pangolin | 25 completed workouts |
| Okapi | 12-week streak |
| Snowy owl | 25 personal bests |
| Pink fairy armadillo | 100,000 kg lifetime volume |
| White tiger | 50 completed workouts |
| Golden snub-nosed monkey | 26-week streak |
| Narwhal | 1,000,000 kg lifetime volume |

Locked rare finds appear in the sticker book as a silhouette with their requirement and progress ("Okapi — 12-week streak · you're at 7").

## 3. Ultra-rare random drops — 3 animals
| Animal | Chance |
|---|---|
| Pink river dolphin | 1-in-100 per qualifying workout, drawn from those not yet owned (under the one-sticker rule, once switched on: 1-in-200, in place of that workout's animal) |
| Kākāpō | same |
| White peacock | same |

Locked ultra-rares show as "???" in the sticker book. Nobody knows which animals they are until someone finds one, which gives the community something to talk about.

## 4. Repeats and shiny variants
- Every time a workout earns a ladder animal again, its count goes up and the sticker shows **×N** (product owner decision, 2026-11-04).
- Each time a qualifying workout earns its ladder animal, roll 1-in-20 for a shiny version (only if not already owned shiny).
- Shiny stickers use the same art with an animated holographic foil overlay in the app, plus a "Shiny!" label.
- The sticker book shows the shiny count: "Shiny: 4 / 30".

## 5. Distance landmarks (distance badges)
Ordered smallest to largest. All values are source-checked (see the change log for contested figures).

| Landmark | Measure (m) |
|---|---|
| Chichén Itzá, El Castillo (height) | 30 |
| Christ the Redeemer, incl. pedestal (height) | 38 |
| Petra, the Treasury (height) | 40 |
| Colosseum (height) | 49 |
| Taj Mahal (height) | 73 |
| Statue of Liberty (height) | 93 |
| Big Ben tower (height) | 96 |
| Great Pyramid of Giza (height today) | 138 |
| Eiffel Tower (height) | 330 |
| Empire State Building (height) | 443 |
| Burj Khalifa (height) | 828 |
| Machu Picchu (altitude) | 2,430 |
| Golden Gate Bridge (length) | 2,737 |
| Mount Fuji (height) | 3,776 |
| Mount Everest (height) | 8,849 |
| Marathon | 42,195 |
| Great Wall of China (length, lifetime goal) | 21,196,000 |

## 6. Legends (gold tier) — 23 mythical creatures
Approved by the product owner on 2026-11-24. Legends are bonuses like rare finds, under the one-bonus-per-workout rule (product owner, 2026-11-10): at most one bonus per workout, in the order **milestone, Legend, landmark, rare find, drop**; any other bonus it earned waits in the queue and comes with a later workout, one at a time. Since the one-sticker rule (2026-11-28) a Legend takes the place of that workout's ladder sticker instead of coming on top of it (workouts finished before then kept both).

**Past history counts**, like rare finds: the client's whole history with this coach is checked at each award, so a client who already has 100+ workouts gets the Dragon with their next award (and other Legends they already qualify for on the workouts after). Nothing is granted without a workout: a Legend only ever comes with a finished workout's award. Owning one is what stops a repeat.

| Group | Legend | How it's earned |
|---|---|---|
| Special | Phoenix | A qualifying workout after at least 14 whole days with no completed workout (last workout on the 1st, back on the 16th or later). Never the very first workout. |
| | Yeti | 12 qualifying workouts in one winter (December to February, client's local time). Any past winter counts. |
| | Baku | 10 qualifying workouts started before 7 am (local time) |
| | Jackalope | 10 qualifying workouts started at or after 9 pm (local time) |
| | Chimera | Personal bests on 3 different exercises in one workout |
| Personal bests | Minotaur · Griffin · Manticore | 10 · 50 · 100 personal bests |
| Weekly streak | Selkie · Kelpie · Sphinx · Pegasus | 6 · 16 · 39 · 52-week streak (best streak counts) |
| Workouts | Centaur · Dragon · Kitsune · Qilin · Hydra · Cerberus | 75 · 100 · 150 · 200 · 300 · 500 workouts |
| Lifetime volume | Roc · Loch Ness monster · Kraken | 2,500,000 · 5,000,000 · 10,000,000 kg |
| Luck | Mermaid · Unicorn | 1-in-150 · 1-in-200 chance on each qualifying workout |

- Workouts and the times above are completed workouts with this coach (coach-logged ones count), in the client's time zone; "started" is the workout's start time. The Phoenix, Yeti, Baku and Jackalope count only **qualifying** workouts (5+ completed sets), so a one-set workout at 6:59 am can't earn the Baku.
- **Luck** is seeded by the log id (`legend:<key>:<log id>`), never `Math.random`: the same workout always gives the same answer, so a retry or a correction can't roll again. Only qualifying workouts get the chance, and only for a Legend not owned yet.
- **Locked Legends** show in the Zoo book's **Legends** section as a silhouette with their requirement, plus progress where the phone has the count ("Dragon — 100 workouts · you're at 42"; workouts, streak, personal bests and volume). The special ones show the requirement only.
- **The reveal card** says "A Legend appears!", the gold **NEW LEGEND** pill, why it came ("100 workouts") and its fact. Community share cards say "Legend!".
- Facts name the culture the creature comes from ("In Japanese folklore, a kitsune grows a new tail every hundred years…").
- The rules are `packages/shared/src/awards/legends.ts` (`legendStatsAt`, `newLegends`), called from `planAward`.

## 7. Switching the new stickers on (phone compatibility)
Build 13 and older phones crash when they draw a sticker they have no art for. So the server grants **no dinosaur and no Legend** until every phone in use knows them: `app_config.new_stickers_min_build` (14, the build that ships them) must be ≤ `app_config.ios_min_build`. Raising the minimum build to 14 after that build is approved switches them on by itself; setting `new_stickers_min_build` to null switches them off again (a waiting Legend then stays in the queue, it is not lost). The phone and the coach site read the same two values (the shared `newStickersOn`): the phone previews the right ladder sticker and shows the Dinosaurs and Legends sections only once they can be earned, and both count the Zoo book as 60 stickers until then, 104 after (`collectionSize`). If the new stickers ship in a later build than 14, change `new_stickers_min_build` to that build first.

## 8. Sticker set 2 (2026-11-28, ships switched off)
The full design is `docs/superpowers/specs/2026-11-28-sticker-set-2-design.md`; the rules are `packages/shared/src/awards/set2.ts` and `planAward`. Still **one sticker per workout**: each of these, when due, takes the animal's place, and the rest wait in the bonus queue.

| Group | Stickers | Earned |
|---|---|---|
| Light animals (ladder, tier light) | Hummingbird 1+ sets · Mouse 3+ · Frog 6+ · Squirrel 10+ · Hedgehog 15+ | The ladder sticker of a workout whose volume reaches no animal (bodyweight, mobility, rehab, cardio), picked by **completed sets** like the ladder (new first, then oldest). Every finished workout has a set, so every workout gets an animal. Repeats ×N, shiny |
| Milestones | Red fox 5 · Wolf 20 · Brown bear 40 · Giant tortoise 125 · Harpy eagle 250 · Simurgh 750 (gold) | The workout that reaches the count (with its "Workout #N" celebration), once. Counts avoid the rare finds' and Legends' |
| Personal bests | Bull 1st · Ram 20th · Golden mammoth 75th (gold) | The workout in which the PR count crosses, once |
| Firsts | Waterfall (drop set) · Otter pair (superset, 2+ exercises done) · Oxpecker & Rhino (a session the coach logged) · Sova (a workout started from 9 pm local) | A workout that does it, once |
| Seasonal | New Year Fireworks (Dec 29–Jan 4) · Lunar New Year Lantern (±3 days) · Halloween Bat (Oct 25–31) · Diwali Diya (±3 days) · Thanksgiving Turkey (Mon–Sun) · Winter Solstice Snowman (Dec 18–24) | A workout finished in the window (client's local date), once per year. Movable dates: `SEASON_DATES` 2026–2031 (extend before 2032); Thanksgiving is worked out |
| Landmarks after week 52 | Gateway of India 60 · Hawa Mahal 68 · Qutub Minar 78 · Grand Canyon 88 · Old Faithful 96 · Gateway Arch 104 | The streak week, like the other landmarks |

**Priority** (`BONUS_PRIORITY`): milestone, seasonal, personal best, Legend, first, landmark, rare find, drop.

**Switching it on:** granted only while `app_config.ios_min_build >= app_config.sticker_set2_min_build`; it ships **null (off)**. Once the build with the art is approved and is the minimum, set `sticker_set2_min_build` to that build. Null switches it off again (waiting set-2 bonuses stay queued). The phone (`useStickerSet2`) and the coach site read the same columns: the Zoo book shows the light animals, a **Moments** section and the longer journey only once it is on (or a sticker is owned), and counts 134 stickers instead of 104 (`collectionSize`).

**Sova and the Jackalope:** the Sova is the *first* workout started from 9 pm (any finished workout); the Jackalope stays the Legend for 10 *qualifying* ones.

## Qualifying workout
A completed workout with at least 5 completed sets. This applies to random drops, shiny rolls, the luck Legends, the Phoenix, the Yeti, the Baku and the Jackalope. Coach-logged workouts count.

## Placeholders during development
Until a sticker's AI-generated art is ready (the dinosaurs and Legends, from 2026-11-24), the app and the coach site draw its emoji from the catalogue (`emoji` in `catalogue.ts`) on a round disc, or a paw 🐾 when it has none. To add the art: save `<key>.png` (the catalogue key, e.g. `t-rex.png`) into the main checkout's `art/stickers/` and rerun `scripts/process-stickers.ts`. It writes the WebP files and regenerates the phone's asset map and the web's `STICKER_ART` list, so the placeholder gives way to the art with no other change. The maps list every sticker whose WebPs are in the app folder, so a folder holding only a new pack works too: sticker set 2's 30 (2026-11-28) were processed straight from the round 2 pack (`tsx process-stickers.ts ~/sovafit-ops/sticker-art/round2/png`). Every catalogue sticker now has its art.
