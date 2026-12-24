// Add food › Recent: + on a food and "Add all N" on a logged meal, and the logged-meal picker's button. Several foods go to
// the chosen meal and day in one call (add_meal_items: all or none, at most MEAL_ITEMS_MAX per meal). Unit tested in
// quick-add.test.ts with the server calls injected.
import { MEAL_ITEMS_MAX } from '@caltracker/shared';
import { addFoodToDayWithRetry, type AddFoodDeps } from './add-food-flow';
import { editMealFor, type FoodTarget } from './food-target';
import type { NewItem } from './food-items-api';

export type QuickItem = Omit<NewItem, 'key' | 'recipe'>;

/** More foods than one meal holds: nothing was sent. */
export class QuickAddTooMany extends Error {
  constructor() {
    super(`A meal holds up to ${MEAL_ITEMS_MAX} foods. Open the meal and untick some.`);
  }
}

export type QuickAddDeps = AddFoodDeps & { isTransient: (e: unknown) => boolean; newKey: () => string; versionsToLog: (list: readonly QuickItem[]) => Promise<string[]>; wait?: (ms: number) => Promise<void> };

/**
 * Adds `list` to the target meal and day; returns the meal id (null when the list is empty). Each food carries a key that
 * is kept in `keys` until the add succeeds, so Try again (or the automatic retry) after a lost reply adds nothing twice;
 * after a success the keys are dropped, so adding the same row again later is a new add. The keys go by the version on the
 * row, so they stay the same if a retry picks another version to log (`versionsToLog`).
 */
export async function quickAddFoods(deps: QuickAddDeps, target: FoodTarget, rowKey: string, list: readonly QuickItem[], keys: Record<string, string>): Promise<string | null> {
  if (list.length === 0) return null;
  if (list.length > MEAL_ITEMS_MAX) throw new QuickAddTooMany();
  const ids = list.map((i, n) => `${target.day}|${target.meal}|${rowKey}|${n}|${i.versionId}|${i.servingLabel}|${i.quantity}`);
  // Read before the wait: closing Edit meal meanwhile must not send the food to another meal of that type.
  const edited = editMealFor(target.meal, target.day);
  const versions = await deps.versionsToLog(list);
  const items: NewItem[] = list.map((i, n) => {
    const id = ids[n] ?? '';
    keys[id] ??= deps.newKey();
    return { versionId: versions[n] ?? i.versionId, servingLabel: i.servingLabel, quantity: i.quantity, key: keys[id] };
  });
  const mealId = await addFoodToDayWithRetry({ ...deps, edited }, target.meal, target.day, items, { isTransient: deps.isTransient, ...(deps.wait ? { wait: deps.wait } : {}) });
  for (const id of ids) delete keys[id];
  return mealId;
}
