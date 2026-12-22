// "Add to <meal>" for one food, with the server calls injected so the rules are unit tested (add-food-flow.test.ts):
// an existing meal of that type on the day that already holds items takes the food; otherwise a new meal is made at the
// time that type is read back from (whenFor), so the meal chosen is the meal shown.
import { mealTypeForTime, pickTargetMeal, type DefaultMeal, type IsoDate, type MealRef } from '@caltracker/shared';
import type { NewItem } from './food-items-api';
import { mealInstant, whenFor } from './food-logic';
import { editMealFor } from './food-target';

export type AddFoodDeps = {
  workspaceId: string;
  mealRefs: (day: IsoDate) => Promise<MealRef[]>;
  add: (
    target: { mealId: string } | { workspaceId: string; eatenAt: string; eatenOn: IsoDate },
    item: NewItem | readonly NewItem[],
  ) => Promise<string>;
};

/** Adds the item (or several, in one call) to `type` on `day`; returns the id of the meal it went to. */
export async function addFoodToDay(deps: AddFoodDeps, type: DefaultMeal, day: IsoDate, item: NewItem | readonly NewItem[], now: Date = new Date()): Promise<string> {
  const edited = editMealFor(type, day);
  if (edited) return deps.add({ mealId: edited }, item);
  const refs = await deps.mealRefs(day);
  const existing = pickTargetMeal(type, refs, (at) => mealTypeForTime(at));
  if (existing) return deps.add({ mealId: existing.id }, item);
  const when = whenFor(type, day, now);
  return deps.add({ workspaceId: deps.workspaceId, eatenAt: mealInstant(when.day, when.minutes), eatenOn: when.day }, item);
}

/** Pause before the one automatic retry of an add that lost its connection. */
export const ADD_RETRY_MS = 1500;

/**
 * addFoodToDay, tried once more after a dropped connection. Safe because the item carries a key (NewItem.key): when the
 * first try reached the server but its reply was lost, the repeat finds the meal and the key and adds nothing.
 * Any other failure (refused, not allowed, rate limit) is passed on at once.
 */
export async function addFoodToDayWithRetry(
  deps: AddFoodDeps,
  type: DefaultMeal,
  day: IsoDate,
  item: NewItem | readonly NewItem[],
  opts: { isTransient: (e: unknown) => boolean; wait?: (ms: number) => Promise<void> },
): Promise<string> {
  try {
    return await addFoodToDay(deps, type, day, item);
  } catch (e) {
    if (!opts.isTransient(e)) throw e;
    await (opts.wait ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))))(ADD_RETRY_MS);
    return addFoodToDay(deps, type, day, item);
  }
}
