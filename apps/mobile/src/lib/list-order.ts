// Add a meal's lists keep the order they opened with (MJ, 24 Dec): a + or Undo reads the foods again, and rows that move
// then are tapped by mistake. They are sorted again the next time the screen opens. Pure functions, unit tested.
import { mealsYouLogged, mostLoggedFirst, recentFrequentFoods, searchMeals, type IsoDate, type LoggedItem, type LoggedMealCard, type MealSearchItem, type MealSize, type RecentFood } from '@caltracker/shared';

/** What finds a row again: `same` = it is still that row; `also` = weaker signs, used when no other row claims the place. */
export type RowKeys = { same: readonly string[]; also?: readonly string[] };

/**
 * `rows` in the order of `first` (the same list from the first read after the screen opened). A row that is several first
 * rows by now (the same meal at two sizes) takes the highest place. Give both lists uncut and the length as `limit`.
 * Rows that were not there: `last` puts them at the end, and in a full list the last rows make room, so what was just logged
 * is always visible (also a row from below the cut that belongs in the list now). `ranked` (typed matches) gives them the
 * place they have in `rows`, with the others in their old order around them.
 */
export function keepOrder<T>(rows: readonly T[], first: readonly T[], keysOf: (row: T) => RowKeys, { limit = Infinity, fresh = 'last' }: { limit?: number; fresh?: 'last' | 'ranked' } = {}): T[] {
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
  const byPlace = rows.filter((r) => at.has(r)).sort((a, b) => at.get(a)! - at.get(b)!);
  if (fresh === 'ranked') {
    let i = 0;
    return rows.map((r) => (at.has(r) ? byPlace[i++] : r)).slice(0, limit);
  }
  // Cut after removed rows are gone, so the next rows move up in their old order.
  const shown = byPlace.slice(0, limit);
  const top = new Set(rows.slice(0, limit));
  const comeIn = [...byPlace.slice(shown.length).filter((r) => top.has(r)), ...rows.filter((r) => !at.has(r))];
  return [...shown.slice(0, Math.max(0, limit - comeIn.length)), ...comeIn].slice(0, limit);
}

/** A meal row (Logged meals, the old Recent list, search): its keys at every size, else the meal it was last logged as. */
export const mealRowKeys = (m: MealSearchItem & { keys?: readonly string[] }): RowKeys => ({ same: m.keys ?? [m.key], also: m.lastMealId ? [`meal:${m.lastMealId}`] : [] });

const MEAL_ROWS = 8;
/** The older Recent list, or the matches of what is typed, in the order of the first read. */
export function mealListInOrder(now: readonly MealSearchItem[], first: readonly MealSearchItem[], query: string): MealSearchItem[] {
  const rows = (items: readonly MealSearchItem[]) => (query.trim() !== '' ? searchMeals(items, query, Infinity) : mostLoggedFirst(items));
  return keepOrder(rows(now), rows(first), mealRowKeys, { limit: MEAL_ROWS, fresh: query.trim() !== '' ? 'ranked' : 'last' });
}

const RECENT_FOODS = 10;
const PAST_MEALS = 5;

/** Recent & frequent foods, in the order of the first read. */
export const foodRowsInOrder = (now: readonly LoggedItem[], first: readonly LoggedItem[], today: IsoDate, hidden?: (foodId: string, lastLoggedAt: string) => boolean): RecentFood[] =>
  keepOrder(recentFrequentFoods(now, today, { hidden, limit: Infinity }), recentFrequentFoods(first, today, { limit: Infinity }), (f) => ({ same: [f.foodId] }), { limit: RECENT_FOODS });

/** Meals you logged, in the order of the first read. */
export const pastMealsInOrder = (
  now: readonly LoggedItem[],
  first: readonly LoggedItem[],
  today: IsoDate,
  opts: { hidden?: (key: string, lastLoggedAt: string) => boolean; sizes?: ReadonlyMap<string, MealSize> },
): LoggedMealCard[] =>
  keepOrder(mealsYouLogged(now, today, { ...opts, limit: Infinity }), mealsYouLogged(first, today, { limit: Infinity }), (m) => ({ same: [m.hideKey], also: m.mealIds }), { limit: PAST_MEALS });

/** Longer than MARKS_WAIT_MS (4 s): with nothing being saved, slow marks with a fast read still give the foods. */
export const SLOW_READ_MS = 4500;
/**
 * Which list Recent shows, chosen once per opening so it is never swapped under a finger: `foods` (Recent & frequent foods),
 * `meals` (the older list: nothing logged as foods, the read failed, or it takes longer than SLOW_READ_MS and the phone has
 * saved meals to show). Null = still reading, grey rows are shown.
 * `marksReady`: the removed rows are known, or their wait is over (always within 7 s, hidden-marks.ts). Until then a read
 * that is already back cannot be shown, so it does not count as slow.
 */
export type RecentListKind = 'foods' | 'meals';
export const firstListKind = (r: { read: boolean; failed: boolean; hasLogged: boolean; slow?: boolean; hasSaved?: boolean; marksReady: boolean }): RecentListKind | null =>
  r.read ? (r.hasLogged ? 'foods' : 'meals') : r.failed || (r.slow && r.marksReady && r.hasSaved) ? 'meals' : null;

/** Of overlapping reads only the newest may answer. Each start returns whether that read is still the newest. */
export function latestOnly(): () => () => boolean {
  let newest = 0;
  return () => {
    const mine = ++newest;
    return () => mine === newest;
  };
}
