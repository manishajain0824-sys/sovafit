// The client's side of the one recipe list (phone): when an item became theirs, "From your coach" and Assigned.
import type { MealMacros } from '../food/food';
import { filterMeals, filterRecipes, type FilterableRecipe, type RecipeFilters } from './recipe-filters';

type Audience = { audience: string; sharedAllAt: string | null };

/**
 * When this coach recipe or Meal became mine, for "Just shared" and the "new recipes" line; null when it is not new to
 * anyone. For all clients it is the time it was set so (none on the Meals that were already there, and nothing for a
 * client who joined later); my own share counts instead only when it came first. A picked item goes by my share.
 */
export function clientShareTime(item: Audience, ownShareAt: string | null, joinedAt: string | null): string | null {
  if (item.audience !== 'all') return ownShareAt;
  if (item.sharedAllAt === null) return null;
  const all = Date.parse(item.sharedAllAt);
  if (ownShareAt !== null && Date.parse(ownShareAt) < all) return ownShareAt;
  return joinedAt !== null && Date.parse(joinedAt) > all ? null : item.sharedAllAt;
}

/** The times of every item in a list that has one, by id (rows as the database gives them). */
export function clientShareTimes(
  items: readonly { id: string; audience: string; shared_all_at: string | null }[],
  shares: readonly { id: string; at: string }[],
  joinedAt: string | null,
): Record<string, string> {
  const own = new Map(shares.map((s) => [s.id, s.at]));
  const out: Record<string, string> = {};
  for (const i of items) {
    const time = clientShareTime({ audience: i.audience, sharedAllAt: i.shared_all_at }, own.get(i.id) ?? null, joinedAt);
    if (time !== null) out[i.id] = time;
  }
  return out;
}

export type ClientEntry<R, M> = { kind: 'recipe'; item: R; sharedAt: string | null } | { kind: 'meal'; item: M; sharedAt: string | null };

type Named = { item: { name: string }; sharedAt: string | null };
const byName = (a: Named, b: Named) => a.item.name.localeCompare(b.item.name);
const at = (e: Named) => (e.sharedAt === null ? 0 : Date.parse(e.sharedAt));

/**
 * "From your coach": recipes and quick recipes (Meals), newest share first, then A to Z. Search looks at both names;
 * the filters work on both, as far as a Meal has what they ask for (filterMeals).
 */
export function coachTabList<R extends FilterableRecipe & { name: string; sharedAt: string | null }, M extends { id: string; name: string; macros: MealMacros }>(
  recipes: readonly R[],
  meals: readonly M[],
  mealSharedAt: Readonly<Record<string, string>>,
  { query, filters }: { query: string; filters: RecipeFilters },
): ClientEntry<R, M>[] {
  const q = query.trim().toLowerCase();
  const entries: ClientEntry<R, M>[] = [
    ...filterRecipes(recipes, filters).map((item): ClientEntry<R, M> => ({ kind: 'recipe', item, sharedAt: item.sharedAt })),
    ...filterMeals(meals, filters).map((item): ClientEntry<R, M> => ({ kind: 'meal', item, sharedAt: mealSharedAt[item.id] ?? null })),
  ];
  return entries.filter((e) => !q || e.item.name.toLowerCase().includes(q)).sort((a, b) => at(b) - at(a) || byName(a, b));
}

/** Add food > Assigned: everything the coach shares with me, A to Z. */
export function assignedList<M extends { name: string }, R extends { name: string }>(meals: readonly M[], recipes: readonly R[]): ClientEntry<R, M>[] {
  return [
    ...meals.map((item): ClientEntry<R, M> => ({ kind: 'meal', item, sharedAt: null })),
    ...recipes.map((item): ClientEntry<R, M> => ({ kind: 'recipe', item, sharedAt: null })),
  ].sort(byName);
}
