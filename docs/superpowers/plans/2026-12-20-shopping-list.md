# Shopping list (nutrition screen 6): plan

Approved for Version 1 by MJ on 19 Dec 2026 (`~/sovafit-ops/decisions-log.md`, line 213): the list from the meal plan,
plus lists the client makes ("New list") and the client's own items ("Add an item").
Sources: `~/sovafit-ops/feedback/2026-12-19-nutrition-ideas/` (mockups v8 screen 6, analysis.md, MJ's round-3 comments 12-13).

## What the client sees (mockup v10, screen 6)
- Title "Shopping list", then "For Mon 21 to Sun 27 Dec · 15 items · 10 still to buy".
- List chips: **Plan list** (always there), the client's own lists (for example "Weekend guests"), **New list**.
- **Add an item** row opens an **Add items** sheet (MJ, 19 Dec, fifth round): "Tap all the things you need."
  A search box ("Search, or type your own"; a typed name becomes a chip), multi-select chips under **Common items**
  (a fixed list in shared code, no purchase history) and **From your recipes** (ingredient names from recipes the
  client can read), then **Add N items** adds them all in one insert. Amounts are set on the list afterwards.
  Chips already on the list show as added. Own items show "Added by you" (for example "Bananas · 6").
- **To buy**: each line shows the name, where it comes from ("Chicken rice bowl · 3 meals") and the summed amount ("540 g").
- **Already have**: ticked lines move here (tick again to move back).
- Footnote: "Plan items come from your recipes, for one person. Your own items stay until you remove them."
- **Share list**: sends plain text through the phone's share sheet. No shop accounts, no delivery, no pantry quiz.
- Coach: no screen. The coach never sees shopping lists (see "Access rules").

## Generate from the meal plan (worked out on the phone, nothing stored)
The plan list is never saved as rows. The phone builds it each time from tables the client can already read:
1. The week's days (Mon-Sun) from the client's assignment, using the same day logic as the meal plan screen
   (`apps/mobile/src/lib/meal-plan-logic.ts` `dayOf`, `planDay` in shared): the coach's day change wins, then the
   client's swap or recipe-book pick, then the plan item. Only the first item of an "or" group counts (`countedItems`).
2. Each counted item becomes lines:
   - `food`: one line, the item's grams (and serving label).
   - `recipe`: the recipe's ingredients, scaled to the amount planned: ingredient grams x (item grams / version
     `total_grams`). Read through `recipe_versions` (the item's version) and `recipe_ingredients` (by `recipe_id`).
   - `coach_meal`: the coach meal's food lines as saved (a plan item is one whole coach meal; it has no grams).
   - `quick` and `pick` with no choice: skipped (no food to buy). The footnote covers it.
3. Lines with the same food (normalised name) and the same unit are summed; the "from" text lists the meals and counts.
4. Week picker: this week, or next week from Friday on (the mockup shows next week on a Saturday). No plan that week:
   the plan list shows "No meal plan this week" and own items still work.

Known gaps (accepted, written in the PR):
- `recipe_ingredients` holds only the recipe's *current* ingredients; the plan points to an older version's numbers.
  If the coach edits a recipe after assigning, the list uses the new ingredients scaled by the old version's weight.
  Good enough for shopping; numbers in the plan are not changed.
- If the coach unshares or deletes a recipe that is still in the plan, the client can no longer read its ingredients:
  the list shows the recipe as one line ("Salmon tray bake · ingredients not available").

## Can a client read the ingredients? (checked in `supabase/migrations`)
Yes, with no new policy and no new security-definer function.
- `recipe_ingredients_select` and `recipe_versions_select` (`20261218450000_n2_recipes.sql`) allow a row when the caller
  can see the recipe (`exists (select 1 from recipes r ...)`, which runs `recipes_select` as the caller).
- `recipes_select` lets a client read their own recipes and coach recipes with a `recipe_shares` row for them, while the
  recipe is not deleted and they are a client of that workspace.
- Every path that puts a coach recipe in a client's plan already shares it (`20261218460000_n4_meal_plans.sql`):
  `assign_meal_plan` (`private.meal_plan_share_recipes`), `set_meal_plan_day` (the coach's day change) and
  `pick_from_recipe_book` / `private.meal_plan_log_picks` (`private.recipe_share_add`).
- `coach_meals_select` already lets any client of the workspace read coach meals.
The DB PR still adds one pgTAP check that pins this (see test 9 below), so a later policy change cannot break the list.

## Tables (migration `20261221000000_shopping_lists.sql`)
Above main's latest (`20261220800000_billing_release_dead_subscription.sql`) and every open PR's migration (highest:
#706 `20261220900000_billing_event_retry.sql`, checked 19 Dec). Re-check with `gh pr list` + `gh pr view --json files`
on the day the DB PR is opened and move the number up if needed. Additive only; deploy before the app PR.

`public.shopping_lists`: one row per own list, plus one row per week for the plan list once the client ticks or adds
something on it (created on first write, never on read).
- `id uuid pk`, `workspace_id uuid not null references workspaces on delete cascade`,
  `client_id uuid not null references auth.users on delete cascade`
- `kind text not null check (kind in ('plan','own'))`
- `name text` (own lists: 1-40 characters, trimmed; plan: null)
- `week_start date` (plan: the Monday of that week; own: null)
- `created_at`, `updated_at timestamptz not null default now()`
- checks: `(kind = 'plan') = (week_start is not null)`, `(kind = 'own') = (name is not null)`, week_start is a Monday
- unique `(client_id, workspace_id, week_start)` where `kind = 'plan'`; index `(client_id, workspace_id)`
- cap: at most 20 own lists per client and workspace (BEFORE INSERT trigger, invoker rights, counts own rows)

`public.shopping_list_items`: own items, and the tick state of plan lines.
- `id uuid pk`, `list_id uuid not null references shopping_lists on delete cascade`
- `source text not null check (source in ('own','plan'))`
- `name text not null` (1-80 characters, trimmed), `amount text` (own only, 0-20 characters, free text such as "6" or "1 kg")
- `plan_key text` (plan only: the merged line's key, normalised name + unit; 1-140 characters)
- `checked boolean not null default false`, `created_at`, `updated_at`
- checks: `(source = 'plan') = (plan_key is not null)`, `source = 'own' or amount is null`
- unique `(list_id, plan_key)` where `plan_key is not null`; index `(list_id)`
- cap: at most 200 items per list (same trigger style)

Free text is kept small and is never shown to anyone but its writer. No jsonb, no files.

## Access rules (RLS)
Key decision: **the client only**. Like `user_food_servings` and `food_favourites`, a coach gets no rows; nothing in the
mockup needs the coach to see a grocery list, and it keeps personal data out of the coach's view.
- Grants: `revoke all ... from anon, authenticated, service_role`; `grant select, insert, update, delete ... to authenticated`.
  Direct writes under RLS (no RPC needed: owner-only rows, the same pattern as `user_food_servings`).
- `shopping_lists`: select / update / delete when `client_id = auth.uid()` and `workspace_id = any(my_client_workspaces())`;
  insert `with check` the same. Update `with check` the same (cannot move a list to another person or workspace).
- `shopping_list_items`: all four when `exists (select 1 from shopping_lists l where l.id = list_id)` (runs the lists
  policy as the caller), with check the same on insert and update (cannot move an item into someone else's list).
- `coach_two_step` restrictive policy: not needed (coaches match no rows).
- Leaving a workspace hides the lists (the `my_client_workspaces` check); deleting the account or workspace removes them.

## pgTAP (`supabase/tests/shopping_lists_rls.test.sql`), written first
Fixture: workspace A (coach A, clients A1, A2), workspace B (coach B, client B1). A1 owns a plan list, an own list and items.
1. A1 reads, adds, ticks, renames and deletes their own lists and items.
2. Cross-client: A2 sees 0 lists and 0 items of A1; A2's update and delete change 0 rows; A2 cannot insert an item into
   A1's list (42501).
3. Coach: coach A sees 0 rows of A1's lists and items, and cannot insert, update or delete them.
4. Cross-workspace: B1 and coach B see 0 rows; B1 cannot insert a list with `workspace_id = A` (42501).
5. A1 cannot insert a list with `client_id = A2`, or update a list to `client_id = A2` or to workspace B (42501).
6. A1 cannot move an item to A2's list by updating `list_id` (42501).
7. Add items is one multi-row insert: if one row targets A2's list the whole insert fails and nothing is added; a batch
   that would pass 200 items is refused.
8. Removed client: after A1 leaves workspace A, A1 sees 0 rows and cannot insert there.
9. Anon sees nothing and can write nothing. Caps (21st own list, 201st item) and the checks (plan list with a name,
   own item with a plan_key, week_start not a Monday, second plan list for the same week) are refused.
10. Ingredient access pinned: after `assign_meal_plan`, A1 reads the plan's recipe versions and `recipe_ingredients`;
   A2 (not assigned, not shared) and B1 read 0 of them; after `unshare_recipe`, A1 reads 0 ingredients.
11. Cascade: deleting A1's account removes their lists and items.
12. Workspace deletion: deleting workspace A (the existing workspace-deletion path) removes every shopping list and
    item in it; workspace B's lists are untouched.

Catalog guards to update in the same DB PR:
- `supabase/tests/deletion_ready.test.sql`: add `shopping_lists(client_id) > auth.users : c` (cascade) to the expected
  foreign keys, plus a seed row so the deletion check covers it.
- `supabase/tests/admin_coach.test.sql` (~line 20): add `shopping_lists` to the list of tables with `workspace_id`.

## Shared pure functions (`packages/shared/src/food/shopping-list.ts`, tests first)
- `planShoppingLines(days, recipes, coachMeals)`: counted items of the week to raw lines (food, recipe scaled by
  item grams / total_grams, coach meal), with "from" meal names.
- `mergeShoppingLines(lines)`: sums lines with the same key (normalised name, `food-norm.ts`; same unit), keeps the
  list of meals and the meal count, sorts by name.
- `shoppingLineKey(name, unit)`: the stable `plan_key` stored for ticks.
- `formatShoppingAmount(grams | ml | count)`: "540 g", "1.4 kg", "60 ml", "6" (reuse `formatMeasureQty`).
- `shoppingListText(title, week, lines, ownItems)`: plain text for Share (to-buy first, then already have).
- `shoppingWeek(today)`: this week, or next week from Friday on.
- `COMMON_SHOPPING_ITEMS`: the fixed common list (Bananas, Milk, Eggs, Bread, Onions, Tomatoes, Spinach, Rice, Coffee, ...).
- `addItemsSuggestions(query, recipeIngredientNames, onList)`: common + recipe chips, de-duplicated by normalised name,
  filtered by the query, marking ones already on the list; a typed name not in either becomes its own chip.
- `newOwnItems(picked, listId)`: trims, drops blanks and duplicates (also against the list), caps at what the
  200-item limit leaves; returns the rows for one insert.
Tests: summing across recipes and days, "or" groups, swaps and coach day changes, unit mismatch (kept as two lines),
rounding, empty week, missing recipe (one fallback line), stable keys.

## Mobile (JS only, OTA, no native change)
- New route `apps/mobile/src/app/(app)/meal-plan/shopping.tsx`, opened from a "Shopping list" button on the meal plan screen.
- New hook `apps/mobile/src/lib/use-shopping-list.ts`: reads the week (existing `useMealPlan` data), recipe versions,
  ingredients and coach meals, then the client's lists and items; ticks, adds, renames and deletes with optimistic UI.
- Add items sheet on the shared BottomSheet shell (#712): search box, two chip groups, "Add N items" button.
- New list and rename in a small sheet (name, 1-40 characters); delete a list or an own item with swipe or a menu.
- Share uses React Native's built-in `Share` (no new dependency). UI follows `docs/design/ui-rules.md`, Light and Dark.
- Maestro: open the list, add Bananas and Milk together in the Add items sheet, tick a plan line, make a list, share (one flow).

## PR split
1. **DB PR** (`feat(db): shopping lists`): migration + pgTAP above. Opus `scope=security` review. Deploys first, alone or
   in a safe batch (not auth or billing; non-destructive, so the fast-track applies).
2. **App PR** (`feat(food): shopping list`): shared functions with tests, mobile screen, hook, Maestro flow.
   Opens as a draft after the DB PR is approved; merges after the DB migration is in production. OTA.
   Depends on the shared BottomSheet (#712, in batch #715) for the Add items sheet.

## Free-tier cost ($0)
- Rows are tiny: a list ~0.2 KB, an item ~0.2 KB. A busy client with 20 lists x 50 items is ~200 KB; 1,000 clients that
  busy would be ~200 MB, but a normal client is a few KB. Plan lines are not stored, only ticked ones (~30 a week).
- No storage, uploads, cron, push, edge function or outside service. Reads are a handful of small selects per open.
- Old plan-week rows: keep in V1; a later cleanup (pg_cron, delete plan lists older than 8 weeks) only if it grows.

## Decided (MJ, 19 Dec 2026)
- Shopping lists are client-only: a coach never sees them (decisions-log). pgTAP cases 2-4 prove the coach, another
  client and another workspace all get nothing.
