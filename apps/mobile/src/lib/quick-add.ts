// Add food › Recent: + on a food and "Add all N" on a logged meal, and the logged-meal picker's button. Several foods go to
// the chosen meal and day in one call (add_meal_items: all or none, at most MEAL_ITEMS_MAX per meal). Unit tested in
// quick-add.test.ts with the server calls injected.
import { MEAL_ITEMS_MAX } from '@caltracker/shared';
import { addFoodToDayWithRetry, type AddFoodDeps } from './add-food-flow';
import type { FoodTarget } from './food-target';
import type { NewItem } from './food-items-api';
import type { MealBoxAt, MealNumbers } from './serving-sheet';

export type QuickItem = Omit<NewItem, 'key' | 'recipe'>;

/** More foods than one meal holds: nothing was sent. */
export class QuickAddTooMany extends Error {
  constructor() {
    super(`A meal holds up to ${MEAL_ITEMS_MAX} foods. Open the meal and untick some.`);
  }
}

/**
 * Adds that were sent and never confirmed: the server may have saved them and only the reply was lost. Noted per
 * workspace, day, meal and source (the past meal and the row), whatever the amount and whichever screen sent it. Kept while the app runs (not
 * only while the screen is open); closing the app forgets them.
 */
export const unsureAdds = new Set<string>();
export type UnsureAdd = { notes: Set<string>; ids: readonly string[] };
export const unsureIds = (workspaceId: string, target: FoodTarget, sources: readonly string[]) => sources.map((s) => `${workspaceId}|${target.day}|${target.meal}|${s}`);
export const isUnsure = (u: UnsureAdd) => u.ids.some((id) => u.notes.has(id));

export type QuickAddDeps = AddFoodDeps & { isTransient: (e: unknown) => boolean; newKey: () => string; /** The keys the foods went in with, once they are in: Undo removes exactly those. */ onAdded?: (keys: string[]) => void; wait?: (ms: number) => Promise<void>; /** Notes that the foods were sent, until they are known to be in (unsureAdds). */ unsure?: UnsureAdd };

/**
 * Adds `list` to the target meal and day; returns the meal id (null when the list is empty). Each food carries a key that
 * is kept in `keys` until the add succeeds, so Try again (or the automatic retry) after a lost reply adds nothing twice;
 * after a success the keys are dropped, so adding the same row again later is a new add.
 */
export async function quickAddFoods(deps: QuickAddDeps, target: FoodTarget, rowKey: string, list: readonly QuickItem[], keys: Record<string, string>): Promise<string | null> {
  if (list.length === 0) return null;
  if (list.length > MEAL_ITEMS_MAX) throw new QuickAddTooMany();
  const ids = list.map((i, n) => `${target.day}|${target.meal}|${rowKey}|${n}|${i.versionId}|${i.servingLabel}|${i.quantity}`);
  const items: NewItem[] = list.map((i, n) => {
    const id = ids[n] ?? '';
    keys[id] ??= deps.newKey();
    return { versionId: i.versionId, servingLabel: i.servingLabel, quantity: i.quantity, key: keys[id] };
  });
  const { unsure } = deps;
  const send: AddFoodDeps['add'] = (to, item) => {
    for (const id of unsure?.ids ?? []) unsure?.notes.add(id); // before the call: from here on it may arrive, whatever the error says
    return deps.add(to, item);
  };
  const mealId = await addFoodToDayWithRetry({ ...deps, add: send }, target.meal, target.day, items, { isTransient: deps.isTransient, ...(deps.wait ? { wait: deps.wait } : {}) });
  for (const id of ids) delete keys[id];
  for (const id of unsure?.ids ?? []) unsure?.notes.delete(id);
  deps.onAdded?.(items.map((i) => i.key ?? ''));
  return mealId;
}

export type AddOutcome = { kind: 'added'; mealId: string; keys: string[] } | { kind: 'no-signal' } | { kind: 'failed'; error: unknown };

/**
 * quickAddFoods with its answer as data. 'no-signal' = the caller may queue the meal by its numbers instead: there was no
 * signal and these foods were never sent, now or by an earlier tap, so they cannot be in the day too. An error's wording is
 * not proof of that ("the network connection was lost" can come after the server saved).
 */
export async function tryAddFoods(deps: QuickAddDeps & { unsure: UnsureAdd; isNoSignal: (e: unknown) => boolean }, target: FoodTarget, rowKey: string, list: readonly QuickItem[], keys: Record<string, string>): Promise<AddOutcome> {
  let sent: string[] = [];
  try {
    const mealId = await quickAddFoods({ ...deps, onAdded: (k) => (sent = k) }, target, rowKey, list, keys);
    return mealId === null ? { kind: 'failed', error: null } : { kind: 'added', mealId, keys: sent };
  } catch (error) {
    return deps.isNoSignal(error) && !isUnsure(deps.unsure) ? { kind: 'no-signal' } : { kind: 'failed', error };
  }
}

/**
 * The serving box's button for a meal: its foods, or its numbers when it has none or there is no signal (`queue` keeps them
 * on the phone). Returns true when the box can close. Never queues while an earlier add of the same meal is unsure.
 */
export async function addMealFromBox(
  deps: { isUnsure: () => boolean; addFoods: () => Promise<'added' | 'failed' | 'no-signal'>; queue: (n: MealNumbers) => Promise<boolean>; refuse: () => void },
  at: MealBoxAt,
  numbers: MealNumbers | null,
): Promise<boolean> {
  if (at.foods.length > 0) {
    const r = await deps.addFoods();
    return r === 'added' || (r === 'no-signal' && numbers !== null && (await deps.queue(numbers)));
  }
  if (!at.macros) return false;
  if (deps.isUnsure()) {
    deps.refuse();
    return false;
  }
  return deps.queue({ macros: at.macros, ...(at.label ? { label: at.label } : {}) });
}

/** The "Added" ticks of one meal and day (`at`), each with the add that made it: Undo clears only that one. */
export type Ticks = { at: string; rows: { key: string; add: string }[] };
export const withTick = (t: Ticks, at: string, key: string, add: string): Ticks => ({ at, rows: [...(t.at === at ? t.rows : []), { key, add }] });
export const withoutTick = (t: Ticks, add: string): Ticks => ({ ...t, rows: t.rows.filter((r) => r.add !== add) });
