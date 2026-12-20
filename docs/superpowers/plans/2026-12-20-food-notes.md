# Food notes (nutrition screen 4): plan

Approved for Version 1 by MJ on 19 Dec 2026 (`~/sovafit-ops/decisions-log.md`, line 215): "4 Food notes (new
client_food_notes table, RLS+pgTAP, Opus security review)". Food notes are not on the spec's "not in Version 1" list,
so the spec needs no change.
Sources: `~/sovafit-ops/feedback/2026-12-19-nutrition-ideas/` (mockups v12 screen 4, analysis.md, review.md, MJ's
comments of 20 Dec 5-7) and `~/sovafit-ops/feedback/asks.md` (20 Dec: "Add meat option, and other", done in the mockup).

## What the client sees (mockup v12, screen 4)
- Title "Food notes", back arrow. Intro: "Tell Coach Maya once. Every plan she builds for you starts from this.
  About 30 seconds." (the coach's first name from the workspace, as elsewhere in the app).
- Four questions on one screen, all optional, as toggle chips (36 pt tall, 14 pt text, 44 pt touch area; MJ, 20 Dec):
  1. **Anything you can't eat?** Peanuts, Tree nuts, Fish, Shellfish, Soy, Eggs, Dairy, Gluten, Meat, **+ Other**.
  2. **Foods you'd rather leave out:** Mushrooms, Onion and garlic, Spicy food, Olives, Seafood, **+ Add your own**.
  3. **What do you enjoy?** two rows:
     - Proteins: Chicken, Eggs, Fish, Beef, Tofu, Beans and lentils, Yogurt and cheese, Nuts and seeds.
     - Meals: Rice dishes, Noodles and pasta, Wraps and sandwiches, Salads, Soups and stews, Stir-fries,
       Grills and roasts, Smoothies.
  4. **Time to cook on a weeknight:** segmented 15 min / 30 min / 45 min + (darker bordered track, full-strength text).
- Footnote: "Only you and Coach Maya see this. If you have an allergy, always check the ingredients yourself."
- One copper button: **Send to Coach Maya** (first time). After that the screen opens with the saved answers and the
  button reads **Save changes**, shown only when something changed (ui-rules §8, "Save appears only when dirty").
- "+ Other" / "+ Add your own" opens an inline text field under the chips (not a second sheet): up to 40 characters,
  Enter adds it as a selected chip; tapping an own chip removes it. At most 5 own items per question.
- The answers are never used to change a plan automatically. The coach reads them and decides.

The chip lists differ from `RECIPE_CATEGORIES` (MJ's sixth round, 20 Dec: broad food groups, not one cuisine), so they
get their own list in shared code instead of reusing the recipe categories as the v10 mockup note said.

## What the coach sees (web)
- **Client page, Food tab:** a read-only "Food notes" card: "Can't eat: Shellfish, Peanuts · Leaves out: Spicy food ·
  Enjoys: Chicken, Eggs, Rice dishes · Weeknights: 30 min", "Updated 20 Dec", and a "New" chip until the coach has
  opened it. No card when the client has sent none (no empty strip, review.md item 11).
- **Assign meal plan dialog** (`apps/web/src/app/(coach)/nutrition/plans/assign-dialog.tsx`): under each picked
  client, one quiet line with their can't-eat and leave-out answers, so the coach checks before assigning.
- The plan builder is not per client (one plan is reused across clients), so it shows nothing.
- Coach never edits the notes. No push. Whether a change also shows in Home › Needs attention is open question 2.

## Table (migration `20261221100000_client_food_notes.sql`)
Above main's latest (`20261220800000_billing_release_dead_subscription.sql`), every open PR's migration (highest:
#706 `20261220900000_billing_event_retry.sql`) and the Shopping list plan's `20261221000000` (#713), checked 20 Dec.
Re-check with `gh pr list` + `gh pr view --json files` on the day the DB PR is opened and move the number up if needed.
Additive only; deploys before the app PR.

`public.client_food_notes`: one row per client and workspace, created on the first send.
- `workspace_id uuid not null references workspaces on delete cascade`,
  `client_id uuid not null references auth.users on delete cascade`, `primary key (workspace_id, client_id)`
- `cannot_eat text[] not null default '{}'`, `leave_out text[] not null default '{}'`,
  `like_proteins text[] not null default '{}'`, `like_meals text[] not null default '{}'`: fixed keys only
  (`peanuts`, `tree_nuts`, `fish`, `shellfish`, `soy`, `eggs`, `dairy`, `gluten`, `meat`; `mushrooms`,
  `onion_garlic`, `spicy`, `olives`, `seafood`; `chicken`, `eggs`, `fish`, `beef`, `tofu`, `beans_lentils`,
  `yogurt_cheese`, `nuts_seeds`; `rice_dishes`, `noodles_pasta`, `wraps_sandwiches`, `salads`, `soups_stews`,
  `stir_fries`, `grills_roasts`, `smoothies`). Checks: `cannot_eat <@ array[...]` per column, and no duplicates.
- `cannot_eat_own text[] not null default '{}'`, `leave_out_own text[] not null default '{}'`: the client's own words.
  Check through an immutable `private.food_note_own_ok(text[])`: at most 5, each trimmed, 1-40 characters, no control
  characters, no case-insensitive duplicates.
- `weeknight_minutes smallint check (weeknight_minutes in (15, 30, 45))` (45 = "45 min +"; null = not answered)
- `updated_at timestamptz not null default now()` (the client's last save), `coach_seen_at timestamptz`
- index `(workspace_id, updated_at desc) where coach_seen_at is null` only if open question 2 is a yes.

No jsonb, no files, no free text longer than 40 characters. The allowed keys are mirrored in shared code with a comment
in both places (the same pattern as `recipe-categories.ts` and the recipes check).

## Access rules (RLS) and functions
Key decision: **the client and every coach (owner or staff) of that workspace, while the person is a client there.**
Allergy answers are health information (analysis.md "Care"), so the coach path follows `client_flags`
(`20261124002000_client_flags_client_access.sql`): the client writes only through functions, the coach only reads.
- Grants: `revoke all ... from anon, authenticated, service_role`; `grant select ... to authenticated`. **No insert,
  update or delete grant**: nobody writes to the table directly.
- `client_food_notes_select`:
  `(client_id = auth.uid() and workspace_id = any(my_client_workspaces()))`
  `or (workspace_id = any(my_coach_workspaces()) and is_client_in(workspace_id, client_id))`.
  The `is_client_in` part hides a past client's notes even if a row is left behind.
- `coach_two_step` restrictive policy (as on the N4 tables): a coach without a secure session reads nothing.
- `public.save_my_food_notes(p_workspace_id uuid, p_cannot_eat text[], p_cannot_eat_own text[], p_leave_out text[],
  p_leave_out_own text[], p_like_proteins text[], p_like_meals text[], p_weeknight_minutes int)`:
  security definer, `set search_path = ''`. Refuses (42501) unless `auth.uid()` is set and `p_workspace_id = any(
  my_client_workspaces())` (current, not paused). There is **no client id parameter**: it always writes the caller's
  own row. Trims and de-duplicates own items, validates every value (22023), upserts, sets `updated_at = now()`,
  `coach_seen_at = null`. All empty and no time: deletes the row instead (nothing to keep).
- `public.clear_my_food_notes(p_workspace_id uuid)`: same caller checks, deletes the caller's row.
- `public.mark_food_notes_seen(p_workspace_id uuid, p_client_id uuid)`: security definer; refuses unless
  `is_coach_of(p_workspace_id)` and `is_client_in(p_workspace_id, p_client_id)`; sets only `coach_seen_at`.
- Each function: `revoke execute ... from public, anon`; `grant execute ... to authenticated`. No dynamic SQL.
- Leaving: `private.client_food_notes_member_left()`, an `after delete on workspace_members` trigger (security
  definer, execute revoked), deletes that client's row for that workspace when `old.role = 'client'`. A re-invited
  client starts empty. Account deletion and workspace deletion remove rows by cascade.

## pgTAP (`supabase/tests/client_food_notes_rls.test.sql`), written first
Fixture: workspace A (owner coach A, staff coach A2c, clients A1, A2), workspace B (coach B, client B1). A1 has sent notes.
1. A1 saves through `save_my_food_notes`, reads the row back, saves again (still one row), clears (row gone).
2. Cross-client: A2 reads 0 rows of A1; A2's save writes only A2's own row (A1's row unchanged); A2's
   `clear_my_food_notes` leaves A1's row.
3. Direct writes: insert, update and delete on the table by A1, A2, coach A and B1 all fail (42501, no grant).
4. Coach visibility: coach A and staff coach A2c (secure session) read A1's row; coach A with two-step required and no
   secure session reads 0 (restrictive policy); coach A calling `save_my_food_notes` for workspace A fails (not a client).
5. Cross-workspace: coach B and B1 read 0 rows of workspace A; B1 saving with `p_workspace_id = A` fails (42501);
   A1 saving with `p_workspace_id = B` fails (42501).
6. `mark_food_notes_seen`: coach A sets it; a new save by A1 clears it again; coach B, A2 and A1 calling it fail (42501).
7. Validation (22023 or check violation): an unknown key, a duplicate key, 6 own items, a blank or 41-character own
   item, a control character, `weeknight_minutes = 20`. Own items are trimmed and "Kiwi"/"kiwi" kept once.
8. Paused client: after A1 is paused, A1 reads 0 rows and cannot save (same as other client tables).
9. Leaving: deleting A1's membership removes A1's row; coach A then reads 0. Re-adding A1 shows no old row.
10. Anon: reads nothing and cannot execute any of the three functions.
11. Function hygiene (catalog): the three functions and the trigger function are security definer with
    `search_path=''`; anon and public have no execute.
12. Cascade: deleting A1's account removes the row; deleting workspace A removes all its rows, workspace B untouched.

Catalog guards to update in the same DB PR:
- `supabase/tests/deletion_ready.test.sql`: add `client_food_notes(client_id)>auth.users:c` to the expected foreign
  keys, plus a seed row so the deletion check covers it.
- `supabase/tests/admin_coach.test.sql` (~line 20): add `client_food_notes` to the tables with `workspace_id`.

## Shared pure functions (`packages/shared/src/nutrition/food-notes.ts`, tests first)
- `FOOD_NOTE_CANNOT_EAT`, `FOOD_NOTE_LEAVE_OUT`, `FOOD_NOTE_PROTEINS`, `FOOD_NOTE_MEALS`, `WEEKNIGHT_MINUTES` with
  labels ("45 min +"), and `FOOD_NOTE_OWN_MAX = 5`, `FOOD_NOTE_OWN_LENGTH = 40` (mirrored in the migration).
- `normaliseFoodNotes(input)`: trims, drops blanks and unknown keys, de-duplicates (case-insensitive), maps a typed own
  item that matches a fixed chip ("peanuts") to that chip, caps own items; returns exactly what the RPC takes.
- `foodNoteConflicts(notes)`: pairs where an "enjoy" chip clashes with a "can't eat" one (fish/fish, eggs/eggs,
  soy/tofu, dairy/yogurt_cheese, peanuts or tree nuts/nuts_seeds, meat/chicken and beef, seafood/fish). The screen
  disables the clashing enjoy chip with a reason ("You said you can't eat fish"); selecting can't-eat unselects it.
- `isFoodNotesEmpty(notes)`, `foodNotesDirty(saved, edited)`.
- `foodNotesSummary(notes)`: the coach card's lines and the assign dialog's short line (can't eat and leave out only),
  own items shown as typed.
Tests: every key has a label; conflicts both ways; typed "Peanuts" becomes the chip; caps and trimming; empty;
summary order and wording; dirty check ignores order.

## Mobile (JS only, OTA, no native change)
- New route `apps/mobile/src/app/(app)/food/notes.tsx`; new hook `apps/mobile/src/lib/use-food-notes.ts` (reads the
  caller's row for `useSession().workspace.workspaceId`, saves through the RPC).
- Entry points: a one-line card on the Food tab while the client has sent none ("Tell Coach Maya what you eat ·
  30 seconds"), and a "Food notes" row on the meal plan screen's menu and in Settings so it can be changed later.
- Chips: existing toggle-chip style (selected = `selected` fill + `on-selected` text, never colour alone),
  `accessibilityRole="button"` with selected state. Segmented control per ui-rules §2.3. Light and Dark.
- States: loading skeleton; inline error + Retry; offline note and the button disabled with a reason; back with
  unsaved changes asks "Discard changes?"; after a send, toast "Sent to Coach Maya".
- Maestro: open Food notes from the Food tab, pick Shellfish, add "Kiwi" with + Other, pick 30 min, send, reopen and see
  the answers kept (one flow).

## Web (coach)
- `apps/web/src/app/(coach)/clients/[clientId]/food-tab/`: load the row in `load.ts`, the card in `food-view.tsx`;
  opening the tab calls `mark_food_notes_seen` when the row is unseen.
- `assign-dialog.tsx`: one summary line under each picked client (one select for all picked clients).
- Vitest for the loaders and the card (empty, new, seen). Playwright: card shows in Light and Dark at the 3 sizes.

## Edge cases
- Client in two workspaces: notes are per workspace (the coach of one never sees what was sent to the other).
- Paused client: cannot open or save (same as the rest of the Food tab); the coach still sees the last notes.
- Removed client: the row is deleted; a re-invite starts empty. Staff coaches see what the owner sees.
- Sends with everything cleared: the row is deleted ("Clear my food notes" in the ··· menu does the same, with a confirm).
- Typed own item equal to a chip becomes the chip; emoji are allowed and counted as characters; 40-character cap
  shown under the field.
- Two devices: the last save wins (one row); the screen reloads the row on focus.
- Coach viewing while the client edits: the coach sees the change on the next load (no realtime needed).
- Older app builds never call the new table or functions; the web change ships after the migration.
- Large text: chips wrap onto more lines, the button stays pinned above the safe area.

## Security-review points (DB PR, Opus `scope=security`)
- Auth: every function checks `auth.uid()`; save and clear take no client id; the coach function needs `is_coach_of`
  (two-step) and `is_client_in`. Definer functions use `set search_path = ''` and schema-qualified names.
- Data access: select policy limited to the client and current workspace coaches; restrictive `coach_two_step`; no
  write grants; past and paused clients covered; cascade on account and workspace deletion; leave trigger.
- Injection: typed array and int parameters, no dynamic SQL, values checked against fixed lists; own text is shown
  only through React text (escaped) on web and mobile, never in HTML, a push, a notification title or a URL.
- Health data handling: notes never go to Sentry, logs or analytics events (the hook logs error codes only); no
  automatic plan changes; the footnote tells the client to check ingredients themselves.
- Secrets: none added. No new service.

## PR split
1. **DB PR** (`feat(db): client food notes`): migration + pgTAP above + catalog guards. Opus `scope=security` review.
   Deploys first, alone or in a safe batch (non-destructive, not auth or billing, so the fast-track applies).
2. **App PR** (`feat(food): food notes`): shared functions with tests, mobile screen and hook, coach web card and
   assign-dialog line, Maestro flow. Opens as a draft after the DB PR is approved; merges after the migration is in
   production. Mobile ships by OTA; web by the normal deploy.

## Free-tier cost ($0)
- One row per client and workspace, under 1 KB: 1,000 clients is under 1 MB.
- No storage, uploads, cron, push, edge function or outside service. One small select per screen open.

## Open questions for MJ
1. Are the v12 chip lists final? They become fixed values in the database, so adding one later needs a migration.
2. Should a new or changed food note show in the coach's Home › Needs attention (like injuries)? Recommended: yes, no push.
3. When a client leaves a coach, delete their food notes? Recommended: yes (health information; the client can resend).
4. Privacy policy: add one line that food allergies are health information seen only by the client and their coach
   (legal page change, MJ's yes needed).
5. Screen 7: bring back the small Food notes card on the coach's client card now that screen 4 is approved?
   Recommended: yes, the read-only card above (coordinate with Builder 1's screen 7 PR).
