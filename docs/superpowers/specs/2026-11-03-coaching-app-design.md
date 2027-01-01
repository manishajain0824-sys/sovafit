# CalTracker — Version 1 Design

**Date:** 2026-11-03
**Status:** Approved
**Product name:** CalTracker
**Domain:** sovafit.app

---

## 1. Purpose and context

### What we're building
A coaching platform where coaches build and assign workout programs, log in-person sessions, track client progress (including InBody body composition), message clients, and run a private community. Clients log workouts, earn badges, and share achievements with their coach's community.

### Why
- The launch coach (a personal trainer with ~50 active clients) currently pays a monthly subscription for Everfit and wants to leave mainly because of **price**.
- Version 1 must let him move all his clients off Everfit. After that, the product will be sold to other coaches as a cheaper alternative.

### Success criteria for Version 1
1. The launch coach runs his whole coaching business on the app and cancels Everfit.
2. A beta with 3–5 of his clients completes successfully before the full switch.
3. Running costs stay low enough to undercut Everfit's per-coach price with a healthy margin.
4. The system is multi-coach from day one, so selling to other coaches needs no re-architecture.

### Roles in building it
- **Product owner (the user):** talks to the coach, sets priorities, tests builds, owns all service accounts.
- **Developer (Claude):** designs and writes all code, tests, and infrastructure configuration.

---

## 2. Scope

### In Version 1
1. Accounts, coach workspaces, client invites
2. Exercise library (built-in + coach-customised + custom)
3. Workout builder (straight sets, supersets/circuits, warm-up and drop sets) and multi-week programs
4. Assigning programs/workouts to a client calendar
5. Client workout logging (phone), works offline
6. Coach logging for a client during in-person sessions (iPad), works offline
7. Coach review of completed workouts, with comments and corrections
8. Badges: weight comparisons, distance comparisons, collection ("your zoo"), monthly/lifetime totals, personal bests, streaks, milestones
9. Share badge cards to the community and save as image
10. Progress tracking: body measurements (InBody), attachments, charts
11. One-to-one coach–client messaging (text + images)
12. One private community per coach workspace (text + images + links)
13. Push notifications
14. In-app account deletion, privacy policy
15. Food logging (meal photos and macros) and coach-set daily macro targets (product owner, 2026-11-07; see `2026-11-07-food-design.md`), and coach shared meals (2026-11-09; see `2026-11-09-food-and-coach-meals-design.md`). Meal plans are item 18.
16. Progress photos (product owner, 2026-12-14; moved out of "not in Version 1"): the client opts in (and can opt out, which deletes every photo), takes front, side and back photos at check-ins (at most 24 check-ins, one photo per angle each), compressed on the phone like other photos. Private: only the client and their coach see them, through short-lived links; never in the community, analytics or anything public.
17. Scheduled check-ins and ready-made automations (product owner, 2026-12-15; moved out of "not in Version 1"; plan in `a1-i1-plan.md`): all start OFF, per client or "all clients" (which creates a separate message to each client, never a broadcast). Clients see only neutral or positive nudges, even when behind on a goal; weight, eating and effort alerts go to the coach only. Luis approves the client wording. A hard workout never switches the day's target automatically: the coach gets a suggestion to try the Training/rest pattern and decides. The finish-sheet "How did it feel?" answer (Easy to Max) is stored as a real 1-5 column, with the old answers backfilled and no new questions for the client. A weekly check-in draft is generated Sunday 18:00 and is never sent without the coach pressing Send. Coach alerts appear only as the web bell and the Insights page: no push and no email.
18. Meal plans (product owner, 2026-12-17; moved out of "not in Version 1"; plan in `n4-plan.md`): the coach builds a 1-4 week repeating meal plan on the web and assigns it to clients the coach picks, with per-day changes. Assigning shares the plan's recipes with those clients only (once per client and recipe). Clients see the plan read-only, can log items as planned, log something else, or swap a planned meal for another meal in the same plan (the coach gets one bell line, no push), and can pick from the recipe book where a slot allows it. Plans never change a client's targets; the plan is checked against each day's target (within 10% per calorie and macro, per meal and per day) and a plan below the client minimum shows a light warning but is not blocked. Wording stays neutral: no fasting, skipping, eating windows or "missed". Shopping lists are in Version 1 (product owner, 2026-12-19: the list from the meal plan, plus lists and items the client makes; client-only: a coach never sees them; plan in `docs/superpowers/plans/2026-12-20-shopping-list.md`). Not in Version 1: auto-generated plans, client-built plans.
19. Staff accounts for gyms and teams (product owner, 2026-12-24; moved out of "not in Version 1"): built switched off, in small steps. Coaches working alone see no change. The rules are in section 3, "Gyms and teams". Each step that changes who can see data, signing in or billing needs the product owner's own yes before it goes live. Gym plans aren't sold until coach billing is live.
20. Coach assistant "Sova" (product owner, 2026-12-31): a chat panel on the coach website that answers questions about the coach's own clients and Sovafit, and drafts a message to one client. Built switched off: off for everyone unless the model key is set on the server; then on per coach, only for coaches an owner admin adds on the admin dashboard (product owner, 2026-12-31; per coach and workspace, at most 2 workspaces, audit-logged; adding needs a fresh two-step code, removing does not; a coach who loses the coach role loses it and does not get it back with the role). The switch is the Sova column of the admin Coaches page, for owner admins; until the clients' off switch is live in the app it can be turned on for test accounts only, and the database enforces that until a later migration says the switch is live. The website asks the server whether to show it; any error in that check means off. The server builds the whole request to the model (fixed model, instructions and tool list; size, output and per-request cost caps; at most 6 model calls per question); the browser cannot add tools, instructions or settings. The assistant reads through the coach's own access (the same row-level security as the website) with a fixed set of read tools: the client list, "who needs me today", one client's week, one client's messages, and where to find a page. It has six kinds of action, each shown as a card the coach must Confirm; nothing changes until then. "Send a message to one client" uses the existing send-message action. "Save and assign a workout" (product owner, 2026-12-31): one workout, from exercises in the coach's library only, for clients the coach names, on one day or any day; the coach edits the draft on the card, and Confirm saves it to the library and assigns it in one step, with the coach's own access, after the database checks again the clients, their switch, the exercises and the day. No programs of several weeks. "Turn pasted program notes into workouts" (product owner, 2027-01-01): the coach pastes up to 6,000 characters, and the code in the coach's browser, not the model, reads the lines with sets and reps, the client, the workouts and the weeks. It works with no uses left, because that takes none. Only lines the code cannot read go to the model, once, as line numbers and text for one client; that reading call never carries the client's name or the other lines (the later "Make N drafts", client pick and "Try again" steps each call the model once); for a client who turned the assistant off nothing is sent, and the server refuses it. The rest of the chat keeps only "Pasted notes" and the number of lines. An exercise name is matched only when it is the library's own name or on a fixed, tested list of other spellings; any other name is the coach's pick, and what was written stays on the card. Lines nobody could read are shown as left out, never guessed. One paste makes up to 7 workouts of one week, for one client, each on its own day or any day. One Confirm saves and assigns them one after another through the same database function as "Save and assign a workout": each workout is all or nothing, the first that fails stops the rest, the card says which were assigned, and trying again never assigns one twice. "Build, assign or end a meal plan" (product owner, 2026-12-31): one plan that repeats every 1, 2 or 4 weeks, from the coach's own recipes and the food database only; the code, not the model, sets portions, calories and dates and checks what is left out against every ingredient list (a dish with no list must be left out or given one first). Confirm saves the plan to the library and assigns it in one step, all or nothing, with the coach's own access, after the database checks again the clients, their switch, the dishes and whether their plans, food notes or lowest calories changed since the card was made; the card says which plan it replaces, when that ends and what the client has afterwards. A day or an average under the client's recommended calories needs an extra tick. Ending a plan keeps today's meals and the plan in the library. A client's food notes, lowest calories and current plan are used only in the coach's browser, for the card; the food notes also filter which dishes go into the plan there. No note text, lowest calories or current plan is sent to the model. "Change a client's calories" (product owner, 2026-12-31): one client's daily calories, a temporary goal between two dates, or a week plan with more calories on 1 to 3 weekdays and the same week total. Only a calorie number the coach typed is used (a week plan with no number moves 200 kcal to each higher day); the model never suggests one. The card shows now and new, and what else it touches. Below the client's recommended calories, or a quarter or more below the usual in one step, Confirm stays off until the coach ticks that it is safe. Confirm goes through the same rules as the nutrition page, with the coach's own access, after the database checks again the client, their switch, the dates and whether their target, week plan or temporary goals changed since the card was made; then a fresh card is shown. "Change who can swap workouts" (product owner, 2026-12-31): one client's "Client can swap workouts" on or off, or on for everyone who has it off; "Also use this for new clients" starts ticked there. The card shows now and new, for everyone also the names and how many are already on, and is counted again at Confirm. A client who turned the assistant off is never changed or named by it, also not by "everyone"; the card says how many that leaves out. Off for everyone stays on the client's Settings page. "Change my units" (product owner, 2026-12-31): the coach's own weight and distance units only, never a client's; a distance the coach never picked follows weight, as on the website, and saved numbers don't change. Who has swaps on, and the units as saved, are read for the card and never sent to the model. The coach's password and sign-in, their subscription and a client's sign-in details are never changed here: Sova says who can, with a link to the coach's own page. Card buttons never call the model or count as a question. It cannot delete, bill, change access or sign-in. Each client has a switch, "My coach's AI assistant may read my data" (product owner, 2026-12-31; on unless the client turns it off): only that client can change it, the coach can see it. Off: the database leaves the client out of every assistant read, the server refuses a conversation that holds their id, a question that names them is answered without the model, and a draft for them is not sent. The coach still sees everything elsewhere. Wording stays neutral and supportive. Limits (database, counted by the server before every model call, all or nothing, fails closed if the check errors or is missing): per coach 20 model calls a minute and 120 a day, per workspace 200 a day, and 250 a day for everyone, UTC days. The drawer shows the coach's own count as "uses left today" (stronger at 10 or fewer) and, at a daily limit, which one was reached (own, team, everyone) and when it resets in the coach's local time; the box and the prompt chips are off until then, while open cards and Confirm still work (product owner, 2026-12-31). The count is of model calls, so one question can use more than one. A call the provider refuses with an error status is given back once (server only); after a timeout, a dropped connection or an unusable answer it stays counted, because the provider may have charged. A refused question uses nothing, and a tap inside a card never calls the model. A call costs at most $0.02 (usually $0.0002 to $0.002), so the assistant spends at most $5 a day (usually under $0.50). All coaches together never spend more than $100 in a UTC month (product owner, 2026-12-31): the database holds a call's worst-case cost before it is made, the real cost from the provider's token counts replaces it after, and an unknown outcome keeps the worst case; at the stop Sova is off for everyone until the 1st. The coach is not told why or until when, only "Sova can't answer that right now. Please try again later."; open cards still confirm. "Ready answers": a short question that matches one of a fixed list of phrasings (who needs me, one client's week, where to find a page, two how-tos, what Sova can do) is answered by Sovafit's own code with no model call, so it uses no uses left; it reads through the same tools and leaves out clients who turned the assistant off, and anything unsure goes to the model. Thumbs up or down on an answer: kept are the kind of answer, the thumb, an optional reason and the coach and workspace; the coach's question only if they tick to share it (thumbs down only), never the answer; only Sovafit staff read it; kept 30 days, and deleted at once with the coach's account. The admin dashboard has a "Sova use" page, admins only: this month's uses and cost per coach, today's uses, the month total and the money stop; the data behind it is numbers per coach per UTC day (never a question, answer or client), kept 35 days, and deleted at once with the coach's account. Sent with each question: the last question in full, the five before it as words only. A question ends at its card or page link, with no further model call. For measuring cost, the server keeps each answered call's token counts, price, stop reason and a random question id for 90 days: never text, and no coach, client or workspace. Not limited yet: counting refused questions and pausing a coach automatically, and a browser restarting a question to reset the per-question cap. At most 2 workspaces can have it (a database rule; raising it is a new migration), and these come before it is on for more than that. Saved chats (product owner, 2026-12-31): a coach's chats with Sova are saved (the coach's words, Sova's text, and each card's words and how it ended; never tool results, food notes or a client's numbers from a card) and only that coach can read, reopen or delete them. At most 30 chats per coach and 200 messages per chat; a chat goes 90 days after its last message, when a client linked to it leaves or is deleted, and with the coach's account. A reopened chat gives the model only the coach's own earlier questions and how the cards ended.

### Explicitly not in Version 1
- Coach self-sign-up and subscription billing (launch coach's workspace is created manually). **Planned before the second coach** (product owner, 2026-11-05):
  - **Platform admin area.** A separate, locked-down area for the owner only, with an audit log of admin actions. It shows:
    - coaches: sign-up date, client count, last active, plan and payment status
    - health counts: sign-ups, invites sent vs accepted, errors
    - actions: set up a coach, suspend a coach, resend an invite

    It shows counts and status, never clients' workouts or body data.
  - **Billing through Stripe Billing and its customer portal.** No billing UI of our own. The app stores each coach's plan and paid status.
- Video uploads of any kind (chat, community, exercise demos)
- Voice notes (group chats and broadcast messages moved into Version 1, approved by the product owner; recorded 2026-12-21)
- AMRAP, EMOM, interval-timer blocks *(pending coach confirmation — see Open Questions)*
- %-of-max / RPE-based prescriptions *(automatic progression was approved by the product owner for Wave 2: see `2026-11-07-auto-progression-design.md`)*
- Multiple community groups per coach (data model allows them)
- Scheduled posts, polls, @mentions, live video
- Automatic InBody sync and InBody file import
- Importing Everfit history
- Auto-generated meal plans, client-built meal plans, food databases and calorie estimates (food logging and daily targets moved into Version 1 on 2026-11-07; coach shared meals, a recipe list with no schedule, on 2026-11-09; meal plans on 2026-12-17, item 18; shopping lists on 2026-12-19, per MJ)
- Habits (coach-assigned tasks are in Version 1; see `docs/product-decisions.md`)
- Automation extras: visual automation builder, birthday/educational content, automatic program assignment or phase release, predictive models, per-exercise RPE, readiness questionnaire (scheduled check-ins and ready-made automations are in Version 1, item 17)
- Coach-themed badge packs
- Session booking / appointment scheduling (planned for a later version)

---

## 3. Users and accounts

### Roles
| Role | Belongs to | Uses |
|---|---|---|
| Coach | Owns one workspace | Web dashboard (laptop), mobile app (iPad/phone) |
| Client | Exactly one workspace | Mobile app (phone) |
| Staff: manager or trainer (not live yet) | One or more workspaces | Web dashboard |

### Workspaces and isolation
- Every piece of business data (clients, programs, workouts, logs, measurements, messages, posts, comments, files) belongs to exactly one workspace.
- Isolation is enforced **in the database** with Postgres Row Level Security (RLS), not only in app code:
  - A coach can read/write only their own workspace's data.
  - A client can read/write only their own data, plus read/write their workspace's community.
  - Clients cannot see other clients' private data (logs, measurements, messages).
- Automated database tests attempt cross-workspace and cross-client access on every change and must fail to access.

### Gyms and teams (product owner, 2026-12-24; not live yet)
- **One workspace per business.** A gym is one workspace with one owner, managers and trainers. A person can work in several workspaces and keep their own; a client is still in exactly one.
- **Owner and managers** see every client's training side: programs, logs, sessions, tasks, body numbers, food. **Trainers** see only their own clients.
- **Private items** are progress photos, private messages, injuries, form answers, documents and coach notes. Only that client's own trainers see them. An owner or manager can add themselves as a client's trainer, and the client is told.
- **A new trainer in the same gym** sees training history, injuries and forms at once. They see photos too: the client is told and can hide them with one tap. An earlier trainer's private messages stay hidden.
- **A covering trainer** steps in for set dates. For the clients they cover they see the training side and injuries, but not forms, documents, coach notes, photos or earlier messages.
- **When a trainer leaves,** the gym keeps the clients, and each one gets a new trainer first. A client can follow the trainer, only by their own yes, and takes a copy of their record. The gym keeps its copy and can't block the move.
- **Moving between businesses** always takes a copy, and the move itself deletes nothing. Photos are copied only if the client chooses. Moves aren't offered until copying is built.
- **Seats:** the owner is free, each trainer uses one, a manager uses one only if they have clients. When every place is taken, a client's yes changes nothing and the screen says so; there is no waiting list.
- **Closing a gym:** 90 days' notice, then its clients, programs and history are deleted for good. Clients are told the exact day and reminded, and before then each client can move their record to a trainer's own space or save a copy, also when their trainer has no space of their own.
- **Still open:** whether a gym keeps a client's photos after the client leaves, and for how long.

### Sign-in
- Email + password
- Sign in with Apple and Sign in with Google (Apple sign-in is required by App Store rules when Google sign-in is offered)

### Client onboarding
1. Coach adds a client in the dashboard (name + email), individually or by CSV upload (name, email).
2. Client receives an email invite with app download links and an invite link.
3. Client signs up; the account is automatically linked to the coach's workspace via the invite.
- Invites expire after 14 days; the coach can resend.
- A client account that signs up without a valid invite is not linked to any workspace and sees a "Ask your coach for an invite" screen.

### Account deletion
- Clients can delete their account in-app (App Store requirement). This removes their personal data; the coach is notified.

---

## 4. Exercises, workouts and programs

### Exercise library
- **Built-in exercises:** imported from **free-exercise-db** (github.com/yuhonas/free-exercise-db, ~870 exercises, Unlicense/public domain). Fields: name, images, instructions, primary/secondary muscles, equipment, category. Shared across all workspaces, read-only.
  - The license file must be verified in the repository before import.
- **"Watch form on YouTube" button** on every exercise: opens a YouTube search for `"<exercise name> form"`. No stored links.
- **Workspace overrides:** a coach can attach to any built-in exercise, for their workspace only:
  - a pinned YouTube URL (replaces the search button for their clients)
  - coaching notes
- **Custom exercises:** coach creates exercises from scratch (name, tracking type, muscles, equipment, notes, optional YouTube URL).
- **Tracking type** per exercise: `weight_reps`, `reps`, `time`, `distance`. Determines logging inputs, badge maths, and PR types.

### Workouts
- A workout is an ordered list of **blocks**:
  - **Straight sets:** one exercise, N sets
  - **Superset / circuit:** 2+ exercises performed in sequence for N rounds
- Each prescribed set has:
  - **Set type:** `normal`, `warmup`, or `drop`
  - Target reps (single value or range), target weight, target time/distance as relevant
  - Rest time (seconds)
  - Note
- **Drop sets:** a `drop` set is attached to the preceding non-drop set. Drops have optional targets (or "to failure") and no rest timer between them.
- Coaches save workouts to a workspace **workout library** for reuse.

### Programs
- A program is a multi-week template: weeks × days, each day holding zero or more library workouts.
- Built in the dashboard on a weekly grid with drag-and-drop.

### Assignment
- Assigning a program to a client with a start date **copies** its workouts onto the client's calendar as client-owned workout instances. Later edits to the program template do not change existing assignments. **Exception: Live Sync** (product owner, 2026-11-06): a program with Live Sync on keeps its active assignments' upcoming, untouched workouts in step with the program (see `2026-11-06-live-sync-design.md`).
- The coach can drop a single workout onto any calendar day, and move, edit, or delete any day's workout on a client calendar.
- The coach's client calendar shows 1, 2 or 4 weeks (Monday to Sunday) or a month; 1 week by default, and the coach's last pick is remembered in their browser. Week views preview each workout's first three exercises. Past workouts are editable: a missed one's plan can be edited (and it can be moved to today or later); a done one's **plan stays read-only** so the log still matches what the client was given, and the coach edits its **logged results** instead (the log's correction form). A done workout is never moved.

---

## 5. Workout logging

### Client logging (phone)
- **Today screen:** today's assigned workout(s) with a Start button.
- **During a workout:**
  - Sets are pre-filled with targets.
  - Each set shows the client's previous result for that exercise ("Last time: 55 kg × 8").
  - Tap ✓ to complete a set; edit weight/reps before or after.
  - Rest timer starts automatically after a completed set; alert by sound/vibration.
  - Mid-workout actions: + Set, + Drop, swap exercise, add exercise, per-exercise note.
- **Finish:** summary (duration, total volume, PRs) → badge reveal.
- **Unplanned workout:** client can start an empty workout and add exercises.
- **Resume:** an in-progress workout survives app close and is resumed on reopen.

### Coach session logging (iPad)
- **Session mode:** coach selects a client → today's workout → the same logging flow with larger touch targets.
- One client at a time.
- Logged workouts are marked **"Logged by coach"** and count identically for history, charts, PRs and badges.
- Client receives a push notification after the coach finishes the session; the badge reveal shows on the client's next app open.

### Single active logger
- A workout instance can be in progress by only one person. When the coach starts it, the client sees "Your coach is logging this session" (read-only), and vice versa.
- Offline edge case: if both sides log the same workout while offline, on sync the first completion wins; the second is saved as a separate workout and the coach is shown both to resolve.

### Forgotten workouts (reminder + auto-finish)
- **Reminder:** each completed set (re)schedules an on-device local notification for **20 minutes** after that set: "Still training? 💪 Tap to finish your {workout name} workout." Logging another set pushes it back; finishing or discarding the workout cancels it. Scheduled locally, so it works offline.
- **Auto-finish:** a workout in progress with no activity for **3 hours** is finished automatically, with its end time set to the **last completed set** (so duration is accurate). History, PRs, totals and badges count normally. The badge reveal shows on next app open with the note "We finished {workout name} for you at {time}." The workout can be reopened to add missed sets.
- Applies equally to coach session logging on iPad (the reminder goes to the coach's device).
- Auto-finish runs on the device when the app next opens or resumes, and server-side (scheduled job) for workouts whose device never reopens, using the last synced set time.

### Offline behaviour
- All logging reads and writes go to an on-device SQLite database kept in sync with Supabase by **PowerSync**.
- A "Not synced yet" indicator is shown until pending changes upload.
- Badge calculation runs on the device from shared code, so the badge reveal works offline; the server recalculates on sync and is the source of truth for the collection and totals.

### Coach home (dashboard and iPad)
- **Today's clients:** clients with a workout assigned today, each with **Log session** (or View when done; "Client is logging" when in progress). No appointment times in V1.
- **Tiles:** Done this week (completed / assigned, with progress bar), New PRs this week, Workouts today, Missed 2+ workouts.
- **Needs attention:** clients with no completed workout in ≥ 5 days (Message), programs ending within 7 days (Assign), and clients with no body measurement in ≥ 30 days (Add scan).
- **Quick search (⌘K on web):** jump to any client.
- iPad supports portrait and landscape; layouts in the design system spec. Phone app is portrait-only.

### Coach review (dashboard)
- **Activity feed:** completed workouts across clients (client, workout, duration, PR count).
- **Workout detail:** planned vs. actual, side by side.
- **Comments** on a completed workout; the client is notified.
- **Corrections:** coach can edit a completed workout (e.g. fix a typo'd weight). Badges, PRs and totals recalculate.

---

## 6. Badges, collection and progress

### Volume and comparisons
- **Workout volume** = Σ (weight × reps) over all completed sets of `weight_reps` exercises, including warm-ups and drops. Bodyweight (`reps`) exercises are excluded in V1.
- **Weight comparison badge:** after each workout, select the heaviest item from our comparison list whose weight ≤ workout volume, and show the multiple ("4,200 kg ≈ 1 elephant").
- **Comparison ladder:** our own list of 30 real animals, common and exotic mixed, from ~4 kg (cat) to ~150,000 kg (blue whale). The exact list and weights are in `docs/design/collection.md`. No Everfit artwork, wording, or list reused.
- **Distance comparison badge:** for `distance` exercises, compare total distance to landmarks (our own list, in `docs/design/collection.md`).

### Collection ("sticker book")
Three tiers of animal stickers, plus shiny variants. Full list and rules: `docs/design/collection.md`.
- **Common and Exotic (ladder animals):** the first time a workout's volume reaches a ladder animal, that animal's sticker is added.
- **Rare finds (achievement-based):** about 10 rare animals, each unlocked by a specific achievement (workout counts, streak lengths, PR counts, lifetime volume). Each locked rare find shows its requirement ("Okapi — 12-week streak").
- **Ultra-rare random drops:** 3 animals. Each qualifying workout has a **1-in-100** chance (1-in-200 under the one-sticker rule once it is switched on) of dropping one the client doesn't own yet.
- **One sticker per workout (2026-11-28, ships switched off):** once on, a finished workout gives at most one sticker: its ladder animal, or a bonus sticker (Legend, landmark, rare find or drop) in its place; other bonuses wait and come one per later workout. Milestones are not stickers. Workouts finished before the change keep everything. Rules: `docs/design/collection.md` ("One sticker per workout").
- **Dinosaurs (2026-11-24):** 21 dinosaurs and other prehistoric animals join the same weight ladder at real weights (one ladder sticker per workout, animal or dinosaur, fixed forever), shown in their own Dinosaurs section.
- **Legends (2026-11-24):** 23 mythical creatures, a gold tier earned by big milestones (special moments, personal bests, streaks, workout counts, lifetime volume, and two luck ones). Like rare finds they are bonuses under the one-bonus-per-workout rule (since 2026-11-28 in place of the ladder sticker, not on top of it), and past history counts. Rules: `docs/design/collection.md` §6–7.
- **Shiny variants:** every time a workout earns its ladder animal, there is a **1-in-20** chance it comes out as a holographic shiny version of that animal. Shiny versions are collected separately and rendered with an animated foil effect in the app (no extra artwork).
- **Qualifying workout** (for random drops and shiny rolls): a completed workout with ≥ 5 completed sets. This stops empty workouts from being used to farm drops. Coach-logged workouts qualify.
- **Fairness and integrity:** random rolls happen on the server when the workout syncs, never on the device. Offline workouts reveal their ladder sticker immediately. Any rare or shiny result appears as a "Surprise!" reveal on next app open after sync.
- **Never purchasable:** nothing in the collection can be bought, so drops are not loot boxes.
- The sticker book shows collected stickers, locked ladder animals ("Next: rhino — 2,300 kg"), locked rare finds (silhouette + requirement), and "???" for ultra-rares not yet found.
- **Showing off:** rare, ultra-rare and shiny reveals use a bigger celebration and can be shared to the community. The share card shows the tier ("Rare find!", "Ultra-rare!", "Shiny!").
- Coach per-client "disable comparison badges" also disables random drops and shinies for that client.
- **Animal fact cards:** every sticker (animals and landmarks) has a fact card with the name, one fun fact (≤ 140 characters), where it lives (animals), and for rare and ultra-rare animals a "How rare?" line where a sourced number exists.
  - The card appears on the reveal screen ("Meet the okapi"), when tapping a sticker in the sticker book (it flips over), and on community share cards.
  - Facts are stored as data (a table seeded from `docs/design/animal-facts.md`), not hard-coded, so they can change without an app release.
  - Every fact is checked against a reliable source before release; sources are recorded in `animal-facts.md`.

### Totals
- Monthly and lifetime volume totals, each mapped to a ladder animal ("This month: 3 elephants").

### Other achievements
- **Personal bests** per exercise, excluding warm-ups: heaviest weight, most reps at a given weight, best estimated 1RM (Epley formula: weight × (1 + reps/30)).
- **Streaks:** consecutive calendar weeks (Mon–Sun, client's timezone) with ≥1 completed workout.
- **Milestones:** 1st, 10th, 50th, 100th completed workout.

### Units
- Each user chooses kg or lb. Values are stored in kg; display converts.

### Sharing
- **Share to community:** results screen creates a community post containing a badge card + workout summary; client can add caption and image.
- **Save image:** renders the same card as an image for sharing outside the app.

### Coach controls
- Workspace badge style: `animals` or `plain` (bronze/silver/gold milestones).
- Per-client toggle to disable comparison badges.

### Progress tracking
- **Body measurements:** weight, body fat %, skeletal muscle mass, lean body mass, BMI, visceral fat level, BMR, plus coach-defined custom metrics. Each entry has a date, who entered it, and optional attachments.
- **Entry:** coach enters InBody values in the dashboard (or app) and can attach the printout (image or PDF ≤ 5 MB). Clients can log their own body weight.
- **Charts:**
  - each body measurement over time
  - per-exercise strength: best set and estimated 1RM over time
  - weekly training volume
- Clients see their own charts; coaches see all their clients'.

---

## 7. Messaging and community

### Messaging
- One conversation per coach–client pair.
- Text and images (≤ 4 per message). YouTube links show a preview and play from YouTube.
- Push notifications, unread counts, "seen" state.
- Coach inbox on dashboard and in the app, sorted by most recent, with unread filter.
- Workout comments live on the workout, not in the chat.
- **Reactions, edit and delete** (product owner, 2026-12-24; coach–client chats and group chats): anyone in the chat can react with one of the six reactions; the sender can edit the text for a short time ("Edited" is shown) and delete their own message at any time ("This message was deleted" stays in its place). In an archived group reactions are frozen, and deleting your own message still works.
- **What is kept after an edit or a delete** (product owner, 2026-12-25): an unreported message is deleted for good. In group chats the words from before an edit are kept for 30 days, and only the coach can read them, through a client's report of that message. A reported message keeps its words (earlier versions and last wording) for the coach while the report is open and for 90 days after the last report is closed; then only the report's facts stay (who wrote it, photo count, who reported it, when, reason, who closed it, outcome). Coach–client chats have no reports, so nothing is kept there. The privacy policy says the same (sections 5 and 9).

### Community
- One community per workspace containing all its clients and the coach. Schema supports multiple groups for later.
- Posts: text, images (≤ 4), links, badge cards.
- Comments on posts, and reactions (❤️ 💪 🔥 👏 😂 🎉, any number of the six) on posts and comments. Reactions replaced the single Like.
- **Coach:** pin posts, delete any post/comment, remove a member.
- **Client:** create posts, comment, react, delete own content.
- **Report and block** (App Store requirement for user-generated content). Reports go to the coach.
- **Privacy:** members see only another member's name and profile photo. Measurements, InBody data and workout details appear only if the client explicitly shares a card.
- **Notifications:** comments on my post, new coach posts; reactions grouped ("Sam and 4 others reacted to your post").

---

## 8. Media and storage

- **No video uploads anywhere in V1.** Videos are referenced as YouTube links only.
- **Image processing on device before upload:**
  - resize to max 1600 px on the long edge
  - encode as WebP (JPEG fallback where WebP encoding is unavailable)
  - target ~200–400 KB per image
  - generate a ~30 KB thumbnail
- Feeds and chats show the full image, whole and uncropped (community posts: full card width, capped at about 80% of the screen height on web and 70% on the phone; chat bubbles: up to about 320 px wide). The thumbnail is the blurred placeholder while it loads, and is used for small previews. Tap still opens the photo on its own.
- Images are cached on device after first load.
- Limits: 4 images per post/message; PDFs ≤ 5 MB (InBody attachments and client documents; client documents moved into Version 1, approved by the product owner; recorded 2026-12-21).
- Storage in Supabase Storage, in workspace-scoped buckets/paths protected by storage policies matching RLS.
- **Estimate for the launch coach:** 50 clients × ~5 images/week × ~300 KB ≈ 4 GB/year. Confirm against current Supabase plan limits and pricing before launch.

---

## 9. Notifications

| Recipient | Event |
|---|---|
| Client | Daily workout reminder (client-chosen time, only on days with an assigned workout) |
| Client | New workout or program assigned |
| Client | Coach logged your session |
| Client | New message |
| Client | Comment on your workout or post |
| Client | New coach post in community |
| Client / Coach | Still training? — 20 min after last logged set of an unfinished workout (local, on-device) |
| Coach | Client completed a workout |
| Coach | New message |
| Coach | New community report |

- Delivered via Expo push notifications.
- Each type can be toggled per user.

---

## 10. Technical architecture

### Stack
| Piece | Technology |
|---|---|
| Mobile + iPad app | Expo (React Native), TypeScript, Expo Router |
| Coach dashboard | Next.js (React), TypeScript |
| Backend | Supabase: Postgres, Auth, Storage, Realtime, Edge Functions |
| Offline sync | PowerSync (on-device SQLite ↔ Supabase) |
| Shared logic | TypeScript package used by both apps |
| Validation | Zod schemas in the shared package |
| Error monitoring | Sentry |
| Web hosting | Cloudflare Workers via OpenNext (`@opennextjs/cloudflare`); app code stays host-agnostic so it can move to Vercel |
| Mobile builds/releases | Expo EAS Build, EAS Submit, EAS Update |

### Repository layout (monorepo, pnpm workspaces + Turborepo)
```
apps/
  mobile/        Expo app (client + coach modes)
  web/           Next.js coach dashboard
packages/
  shared/        types, Zod schemas, badge/volume/PR/streak calculations, units
supabase/
  migrations/    schema + RLS policies (SQL, version-controlled)
  seed/          free-exercise-db import, comparison lists
  tests/         pgTAP database and RLS tests
```

### Key boundaries
- **Shared package** contains pure functions with no I/O (volume, comparison selection, PR detection, streaks, unit conversion). Both apps and Edge Functions import it. It is the single source of truth for badge maths.
- **Database** owns authorization (RLS) and data integrity (constraints, foreign keys).
- **Edge Functions** handle server-side work: sending invites, push notification fan-out, authoritative badge/collection recalculation on sync, account deletion.
- **Mobile app** reads/writes logging data through PowerSync's local database; other features (community, messaging) use Supabase directly with Realtime subscriptions.

### Environments
- **Local:** Supabase CLI local stack, seed data only.
- **Staging:** separate Supabase project + Cloudflare Workers staging deployment + internal app builds. Used by the product owner for testing.
- **Production:** separate Supabase project, production Cloudflare Workers deployment, store builds.
- Real client data is never copied into local or staging.

---

## 11. Quality and testing

- TypeScript `strict` mode everywhere; database types generated from the schema (`supabase gen types`).
- **Unit tests (Vitest):** all shared calculations — volume, comparison selection, collection unlocks, PRs (incl. warm-up exclusion and drop sets), streak boundaries and timezones, unit conversion.
- **Database tests (pgTAP):** RLS isolation — coach ↔ other workspace, client ↔ other client, client ↔ coach-only data, storage access.
- **End-to-end tests:** web with Playwright; mobile with Maestro. Critical flows:
  1. Coach invites client → client signs up → is linked
  2. Coach assigns program → client sees calendar
  3. Client logs workout offline → reconnects → coach sees it
  4. Coach session-logs on iPad → client gets notification and badge
- **CI (GitHub Actions):** typecheck, lint, unit tests, database tests on every change; deploy blocked on failure.
- Database changes only via versioned migrations.
- Daily automated database backups (Supabase paid plan).
- Sentry on web and mobile.

---

## 12. Error handling

- **Network loss during logging:** writes stay local; sync indicator shown; automatic retry.
- **Network loss elsewhere** (messaging, community): clear "You're offline" state; messages queue and send on reconnect; posts fail with a retry option.
- **Image upload failure:** retry with backoff; post/message shows a failed state with "Retry".
- **Concurrent logging:** see Section 5 single-active-logger rule and offline conflict rule.
- **Invalid input:** Zod validation on client and in Edge Functions; database constraints as final guard (e.g. non-negative weight, reps).
- **Auth/session expiry:** silent refresh; on failure, return to sign-in without losing unsynced logs.

---

## 13. Compliance and store requirements

- In-app account deletion (Apple).
- Report and block for user-generated content (Apple).
- Sign in with Apple alongside Google (Apple).
- Privacy policy and terms of service, covering body-composition data as health-related data. Applicable regulations depend on where the business and its clients are located (see Open Questions).

---

## 14. Accounts the product owner must create

Apple Developer Program, Google Play Console, Supabase, Cloudflare, Resend, Expo, GitHub, Sentry, PowerSync, domain name. All owned by the product owner.

---

## 15. Build order

1. **Foundation:** monorepo, CI, Supabase schema + RLS + tests, auth, workspaces, invites, exercise library import
2. **Programs:** workout builder (blocks, set types, drop sets), workout library, program builder, assignment, client calendar
3. **Logging:** client logging, coach session mode (iPad), PowerSync offline, single-active-logger, coach review/comments/corrections
4. **Badges and progress:** shared badge maths, comparisons, collection, totals, PRs, streaks, milestones, sharing cards, body measurements, charts
5. **Messaging and community**
6. **Polish and beta:** notifications, account deletion, privacy policy, store submission, beta with 3–5 clients, then full migration off Everfit

Each phase gets its own detailed implementation plan.

---

## 16. Open questions

| # | Question | Owner | Affects |
|---|---|---|---|
| 1 | How does the coach currently get InBody results into Everfit (typed, photo/PDF, exported file)? Which metrics does he use? | Product owner → coach | Section 6 progress tracking; whether file import moves into V1 |
| 2 | Does the coach use AMRAP or timed interval sections? | Product owner → coach | Section 4; whether these block types move into V1 |
| 3 | What does the coach pay Everfit per month, and on which plan? | Product owner → coach | Pricing for other coaches |
| 4 | Does Everfit allow exporting client/workout data? | Developer to research | Possible post-launch import tool |
| 5 | ~~Product name and domain~~ Resolved: CalTracker, caltracker.app (renamed Sovafit, sovafit.app, Dec 2026) | Product owner | Branding, app store listing |
| 6 | ~~Badge illustrations~~ Resolved: AI-generated by the product owner using `docs/design/sticker-prompt-pack.md`; Claude processes them into stickers. Fluent Emoji placeholders until then. | Product owner | Section 6 visuals |
| 10 | **Decide before onboarding a second coach (blocking):** claiming invites by email only — decide whether a client joins via the specific invite link, or chooses when several coaches invited them (prevents one coach intercepting another's new client). | Product owner | Section 3 onboarding |
| 7 | Which countries are the business and its clients in? | Product owner | Privacy policy, data regulations |
| 8 | Confirm current Supabase and PowerSync pricing and free-tier limits | Developer | Cost model |
| 9 | Verify free-exercise-db license file before import | Developer | Section 4 |
