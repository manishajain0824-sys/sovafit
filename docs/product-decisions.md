# Product decisions and working rules

Decisions the product owner made from November 2026, collected for whoever runs the product next. They were kept in working notes outside the repo until now. Later entries override earlier ones. **Check current code before treating anything listed as "to do" as unfinished.**

Related: the product spec `docs/superpowers/specs/2026-11-03-coaching-app-design.md` (source of truth), feature specs and plans in `docs/superpowers/`, the UI rulebook `docs/design/ui-rules.md`, and the runbooks in `docs/runbooks/` (start with `production-checklist.md`).

---

## 1. Product rules (never break)
- **No rest timer, anywhere.** It was removed on purpose (2026-11-19): no auto-start after a set, no timer on the lock screen, widget or Live Activity. A coach's rest shows as text only. After logging a set, go straight to the next set.
- **Smart search everywhere.** Every search box on web and phone uses the shared typo-tolerant engine in `packages/shared/src/exercises/search.ts`. It handles typos, prefixes, word order, plurals, accents and case, and ranks exact, then prefix, then fuzzy matches. Reuse or extract it; never write ad-hoc `includes()` matching.
- **Three screen sizes.** Every coach-website screen must work on iPhone (~390 px), iPad (820×1180 portrait, the launch coach's main device) and desktop. When touching an existing screen, fix its phone and desktop layout too.
- **Units:** pounds (lb) by default for US coaches. Converted weights are rounded for display to the nearest 0.5 kg or 1 lb.
- **Media:** no video uploads. Images are compressed on the device.
- **Exercise photos:** the scraped free-exercise-db photos are OK for staging and TestFlight only. **They must be replaced before public launch.**

## 2. How UI changes are made
- **Mockup first.** No screen is built or changed until the product owner approves a visual mockup with sample data. Exceptions: tiny tweaks the owner dictates exactly, and pure bug fixes. Even then, say what will change.
- **Mockup checklist:**
  1. iPhone, iPad and desktop boards for coach screens.
  2. Explanations go in yellow callouts *beside* the screen, never inside it (text inside reads as app copy).
  3. Use real exercise photos, not grey boxes.
  4. Render to PNG and look at it before showing anyone. Approved boards once shipped with template placeholders.
  5. Have an independent reviewer check the PNGs.
  6. Use the theme the user actually sees (the coach site is dark by default).
  7. No rest timer.
- **UI rulebook** (`docs/design/ui-rules.md`):
  - breakpoints: phone <600, tablet 600–1199, desktop ≥1200;
  - one adaptive pop-up (bottom sheet on phone, centred on larger screens), and no nested pop-ups;
  - one button set and one search box;
  - on phones, the main action sits in a bottom bar;
  - Back always goes back one step, so full-screen editors and sheets must add a history entry.
- Navigation on phones: bottom tab bar Home / Clients / Messages / Programs / More. Say "Messages", not "Inbox".

## 3. Testing rules
- Test it yourself. Use iOS Simulators (iPhone SE, a current iPhone, an iPad) driven with Maestro before asking anyone to try something on a phone. Only real touch feel and push notifications need a physical device.
- Test what a real person sees, not only that a feature works. Maestro flows save screenshots (with the on-screen keyboard showing). Once per TestFlight release, someone reviews them for:
  - things hidden by the keyboard;
  - things cut off or off-centre;
  - tap targets that are too small;
  - too many taps;
  - confusing words.
- Before saying work is done, run typecheck, lint and all tests, and show the output (see `CLAUDE.md`).

## 4. Release rules
- **One big change per release** (one app build or one coach-site feature).
- About **one app update per week**, bundling what's ready. Urgent fixes are the only exception.
- **Before forcing an app update** (raising `ios_min_build`): do a ~5-minute check on a real device (sign in, main screens), and wait about **1 day after Apple approval**.
- **Coach-site deploys:** never while the coach is likely using it (evenings, US Eastern time). A mid-session deploy once broke an open page.
- No auto-merge. Every pull request gets one independent review before merge. Depth scales with risk: full review and a re-review for migrations, security rules (RLS), sign-in and shared logic; one pass for UI.
- There are no over-the-air app updates. A server change that sends new values to the phone can crash older builds. Keep phone parsing tolerant of unknown values, and ship server changes right before a phone build.

## 5. Engineering workflow notes
- Each work branch starts from freshly fetched `main`. Migration numbers must be newer than `main`'s newest, so open PRs renumber after each merge.
- The Mac has limited memory and disk:
  - at most one extra local Supabase stack;
  - at most 2 heavy builds at once;
  - no parallel end-to-end runs during Xcode builds;
  - keep 10 GB or more free;
  - delete merged worktrees and their Xcode DerivedData folders.
- Never commit real emails, client names or secrets. Never upload test traces or screenshots from runs that use real logins.
- CI runs on GitHub-hosted runners. Don't add a self-hosted runner.
- **Repo visibility:** the repo is **public** today and is planned to go **private** (owner, Dec 2026). Private repos get limited free GitHub Actions minutes (2,000 a month); one full CI run is ~56 billed minutes. Watch usage, batch pushes, or add a paid budget.

## 6. Launch decisions
- **Name:** Sovafit (domain `sovafit.app`). The code and stores still say "CalTracker", so a rebrand is needed:
  - name, logo and colours via the central palettes;
  - ~80 UI strings;
  - domain, email, store name.
- **Accounts:** fresh accounts for the business at launch: GitHub, Supabase, Cloudflare, PostHog, an Apple company account (needs a D-U-N-S number), domain and email. No personal names on anything public.
- **Trademark:** not filed. A first-pass check found a personal-training studio called "SoVa Fitness" (Danville, VA) using a similar name. Have a trademark lawyer review this before filing.
- **Payments at the start:** coaches pay outside the app. The app stays free, with no prices or buy buttons inside it (Apple rule).
- **Production isn't set up yet**; everything runs on staging. Follow `docs/runbooks/production-checklist.md`. Security items marked "before production" in that list and in the specs must be done first.

## 7. Feature decisions worth knowing
- **Lock-screen workout card (Live Activity, iOS 17+):**
  - shows the exercise, set N of M and weight × reps;
  - ✓ logs the set as planned, and tapping the card opens that set;
  - supersets go round by round; "pick one" exercises say "Choose in app".
  - Today the card ends when the coach takes over. **Next:** keep it during takeover via push updates, showing "Coach is logging" with no ✓.
- **Coach logger:** free exercise Swap with Undo (shipped).
- **Community share card:** sticker and headline only, with no workout name or set counts.
- **Supersets:** only the current round is open; it folds automatically when finished and the next opens.
- **Coach-assigned tasks:** any text, a due date, repeat daily or weekly, a 9am push on the due day, a client tile "From <coach>" with tick and Undo.
- **Coach-managed clients** (no app; the coach logs everything): a real client account with no login, consent via a printable form plus a required "client agreed on [date]" checkbox, and they count toward the coach's plan.
- **Stickers:** landmark stickers follow a streak journey, where each week with at least one workout moves the client to the next landmark. Missing a week keeps what's collected but restarts the journey. Repeats show ×N, with a 1-in-20 shiny chance.
- **Group chats, broadcasts and client documents (2026-12-21):** all three stay in Version 1. The product owner approved them; the spec had still listed group chats and broadcasts as "not in Version 1". Client documents: a PDF up to 5 MB or an image, kept on the client's record. Voice notes stay out of Version 1.
- **Gyms and teams (2026-12-24):** staff accounts move into Version 1, built switched off. One workspace per business; a person can belong to several. The rules are in the spec, section 3, "Gyms and teams". Going live with anything that changes who can see data, signing in or billing needs the product owner's own yes, and so do the first real gym and any price or sale.
- **Fitness assessment** (post-launch, large): see the assessment specs and plans in `docs/superpowers/`. Content must be reviewed by the coach. Avoid diagnosis wording.

## 8. Backlog (not started or partly done)
- AI calories from a meal photo (the client confirms and edits; mind the privacy of food photos).
- Apple Health workout import; Whoop integration.
- Lock-screen card during coach takeover (see above).
- Coach exercise pictures on the coach site (PR #235); "your pick" exercises (#227).
- A small UI-standards PR for 3 remaining audit allowlist items (Exercises ×2, Workout builder).
- Update the Maestro flows (sticker reveal, log workout, tabs) and fix leftover test workouts from the e2e helper.
- Client app: when a coach signs in, say "This is a coach account — use the coach website".
- New clients with no plan: the Today screen is missing the Food card.
- A full security and code review before production (an earlier review was paused part-way).
