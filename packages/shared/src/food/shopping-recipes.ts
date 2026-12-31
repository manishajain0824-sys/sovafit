// Recipes the client put on a shopping list (shopping_list_recipes, migration 20261230200000): only "recipe X at N
// servings" is saved; the lines are worked out with the plan list's own sums, so they add on top of the plan's.
// Everything here is pure.
import { formatMeasureQty } from './household-units';
import { mergeShoppingLines, planShoppingLines, type ShoppingLine, type ShoppingMeal, type ShoppingRecipe } from './shopping-list';

/** One recipe on a list. */
export type RecipeEntry = { recipeId: string; servings: number };
/** A recipe the client can read now, with its current version. */
export type EntryBookRef = { recipeId: string; versionId: string; name: string };

/** The name of an added recipe the client can no longer read. */
const UNREADABLE = 'Recipe';

/**
 * The added recipes as shopping meals, at their current version. Give them to `planShoppingLines` as one more day next to
 * the plan's. A recipe missing from `book` stays as a line without ingredients, so it can still be removed.
 */
export function recipeEntryMeals(entries: readonly RecipeEntry[], book: readonly EntryBookRef[]): ShoppingMeal[] {
  return entries.map((e) => {
    const b = book.find((r) => r.recipeId === e.recipeId);
    return { kind: 'recipe', name: b?.name ?? UNREADABLE, versionId: b?.versionId ?? null, servings: e.servings, entryRecipeId: e.recipeId };
  });
}

/** The line keys of one added recipe: the ticks to clear when it is added or replaced, and how many ingredients it has. */
export function recipeEntryKeys(entry: RecipeEntry, book: readonly EntryBookRef[], recipes: Readonly<Record<string, ShoppingRecipe>>): string[] {
  return mergeShoppingLines(planShoppingLines([recipeEntryMeals([entry], book)], recipes, {}))
    .filter((l) => !l.unavailable)
    .map((l) => l.key);
}

/** A list's lines: its plan days (none for an own list) with the recipes added to it on top. */
export function listShoppingLines(
  days: readonly (readonly ShoppingMeal[])[],
  entries: readonly RecipeEntry[],
  book: readonly EntryBookRef[],
  recipes: Readonly<Record<string, ShoppingRecipe>>,
  coachMeals: Readonly<Record<string, string>>,
): ShoppingLine[] {
  return mergeShoppingLines(planShoppingLines([...days, recipeEntryMeals(entries, book)], recipes, coachMeals));
}

/** The line sheet's button that takes an added recipe off the list. */
export function removeRecipeText(name: string): string {
  return `Remove ${name} from the list`;
}

/** The recipe page's button: "On your list" only while the list holds the recipe at the stepper's servings. */
export function entryButtonState(savedServings: number | null, stepperServings: number): 'add' | 'on_list' {
  return savedServings !== null && Math.round(savedServings * 100) === Math.round(stepperServings * 100) ? 'on_list' : 'add';
}

/** "8 ingredients added for 6 servings". */
export function addedToast(ingredients: number, servings: number): string {
  return `${ingredients} ${ingredients === 1 ? 'ingredient' : 'ingredients'} added for ${formatMeasureQty(servings)} ${servings <= 1 ? 'serving' : 'servings'}`;
}

/** The badge: lines of one list still to buy. `items` are that list's saved rows (own items, and ticks of worked-out lines). */
export function openCount(
  lines: readonly Pick<ShoppingLine, 'key'>[],
  items: readonly { source: 'own' | 'plan'; plan_key: string | null; checked: boolean }[],
): number {
  const ticked = new Set(items.filter((i) => i.source === 'plan' && i.checked).map((i) => i.plan_key));
  return lines.filter((l) => !ticked.has(l.key)).length + items.filter((i) => i.source === 'own' && !i.checked).length;
}

export type RecipeListTarget = { kind: 'plan' } | { kind: 'own'; listId: string } | { kind: 'new'; name: string };

/**
 * Which list a recipe goes on (Luis, 29 Dec): with a meal plan this shopping week, that week's Plan list; without, the
 * client's first own list, made as "My list" when they have none.
 */
export function recipeListTarget(hasPlan: boolean, lists: readonly { id: string; kind: string; created_at: string }[]): RecipeListTarget {
  if (hasPlan) return { kind: 'plan' };
  const first = lists.filter((l) => l.kind === 'own').sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  return first ? { kind: 'own', listId: first.id } : { kind: 'new', name: 'My list' };
}

/**
 * The list the Shopping list screen opens first, and the one the badge counts: the Plan list, or without a plan this week
 * the list recipes go on (the first own list). A Plan list holding items the client typed still wins over an own list
 * with no recipe on it, so those are not hidden.
 */
export function openingList(
  hasPlan: boolean,
  lists: readonly { id: string; kind: string; created_at: string }[],
  entries: readonly { listId: string }[],
  items: readonly { list_id: string; source: 'own' | 'plan' }[],
): string {
  const target = recipeListTarget(hasPlan, lists);
  if (target.kind !== 'own') return 'plan';
  if (entries.some((e) => e.listId === target.listId)) return target.listId;
  const typed = lists.some((l) => l.kind === 'plan' && items.some((i) => i.list_id === l.id && i.source === 'own'));
  return typed ? 'plan' : target.listId;
}
