// Add a meal's lists keep the order they opened with (MJ, 24 Dec): a + or Undo reads the foods again, and rows that move
// then are tapped by mistake. They are sorted again the next time the screen opens. Pure functions, unit tested.
import { mealsYouLogged, mostLoggedFirst, recentFrequentFoods, searchMeals, type IsoDate, type LoggedItem, type LoggedMealCard, type MealSearchItem, type MealSize, type RecentFood } from '@caltracker/shared';

/** What finds a row again: `same` = it is still that row; `also` = weaker signs, used when no other row claims the place. */
export type RowKeys = { same: readonly string[]; also?: readonly string[] };

/**
 * `rows` in the order of `first` (the same list from the first read after the screen opened). Rows that were not there come
 * last, in their own order. A row that is several first rows by now (the same meal at two sizes) takes the highest place.
 * Give both lists uncut and the length as `limit`, or a row could push another one out.
 */
export function keepOrder<T>(rows: readonly T[], first: readonly T[], keysOf: (row: T) => RowKeys, limit = Infinity): T[] {
  const placeOf = new Map<string, number>();
  first.forEach((row, place) => {
    const k = keysOf(row);
    for (const key of [...k.same, ...(k.also ?? [])]) if (!placeOf.has(key)) placeOf.set(key, place);
  });
  const takenBy = new Map<number, T>();
  const at = new Map<T, number>();
  for (const kind of ['same', 'also'] as const) {
    for (const row of rows) {
      for (const key of keysOf(row)[kind] ?? []) {
        const place = placeOf.get(key);
        if (place === undefined || (takenBy.has(place) && takenBy.get(place) !== row)) continue;
        takenBy.set(place, row);
        at.set(row, Math.min(place, at.get(row) ?? Infinity));
      }
    }
  }
  const last = first.length;
  return [...rows].sort((a, b) => (at.get(a) ?? last) - (at.get(b) ?? last)).slice(0, limit);
}

/** A meal row (Logged meals, the old Recent list, search): its keys at every size, else the meal it was last logged as. */
export const mealRowKeys = (m: MealSearchItem & { keys?: readonly string[] }): RowKeys => ({ same: m.keys ?? [m.key], also: m.lastMealId ? [`meal:${m.lastMealId}`] : [] });

const MEAL_ROWS = 8;
/** The older Recent list, or the matches of what is typed, in the order of the first read. */
export function mealListInOrder(now: readonly MealSearchItem[], first: readonly MealSearchItem[], query: string): MealSearchItem[] {
  const rows = (items: readonly MealSearchItem[]) => (query.trim() !== '' ? searchMeals(items, query, Infinity) : mostLoggedFirst(items));
  return keepOrder(rows(now), rows(first), mealRowKeys, MEAL_ROWS);
}

const RECENT_FOODS = 10;
const PAST_MEALS = 5;

/** Recent & frequent foods, in the order of the first read. */
export const foodRowsInOrder = (now: readonly LoggedItem[], first: readonly LoggedItem[], today: IsoDate, hidden?: (foodId: string, lastLoggedAt: string) => boolean): RecentFood[] =>
  keepOrder(recentFrequentFoods(now, today, { hidden, limit: Infinity }), recentFrequentFoods(first, today, { limit: Infinity }), (f) => ({ same: [f.foodId] }), RECENT_FOODS);

/** Meals you logged, in the order of the first read. */
export const pastMealsInOrder = (
  now: readonly LoggedItem[],
  first: readonly LoggedItem[],
  today: IsoDate,
  opts: { hidden?: (key: string, lastLoggedAt: string) => boolean; sizes?: ReadonlyMap<string, MealSize> },
): LoggedMealCard[] =>
  keepOrder(mealsYouLogged(now, today, { ...opts, limit: Infinity }), mealsYouLogged(first, today, { limit: Infinity }), (m) => ({ same: [m.hideKey], also: m.mealIds }), PAST_MEALS);

/**
 * Which list Recent shows, chosen once per opening so it is never swapped under a finger: `foods` (Recent & frequent foods),
 * `meals` (the older list: nothing logged as foods, or the read failed). Null = still reading, grey rows are shown.
 */
export type RecentListKind = 'foods' | 'meals';
export const firstListKind = (r: { read: boolean; failed: boolean; hasLogged: boolean }): RecentListKind | null =>
  r.read ? (r.hasLogged ? 'foods' : 'meals') : r.failed ? 'meals' : null;

/** Of overlapping reads only the newest may answer. Each start returns whether that read is still the newest. */
export function latestOnly(): () => () => boolean {
  let newest = 0;
  return () => {
    const mine = ++newest;
    return () => mine === newest;
  };
}
