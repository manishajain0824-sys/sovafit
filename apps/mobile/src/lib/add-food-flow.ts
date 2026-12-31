// "Add to <meal>" for one food, with the server calls injected so the rules are unit tested (add-food-flow.test.ts):
// an existing meal of that type on the day that already holds items takes the food; otherwise a new meal is made at the
// time that type is read back from (whenFor), so the meal chosen is the meal shown.
import { mealTypeForTime, pickTargetMeal, type DefaultMeal, type IsoDate, type MealRef } from '@caltracker/shared';
import type { AddTarget, NewItem } from './food-items-api';
import { mealInstant, whenFor } from './food-logic';
import { editMealFor } from './food-target';

export type AddFoodDeps = {
  workspaceId: string;
  mealRefs: (day: IsoDate) => Promise<MealRef[]>;
  add: (target: AddTarget, item: NewItem | readonly NewItem[]) => Promise<string>;
  /** The meal open in Edit meal when the add was tapped (null: none), for a caller that waits before adding. Left out: read now. */
  edited?: string | null;
};

/** Adds the item (or several, in one call) to `type` on `day`; returns the id of the meal it went to. */
export async function addFoodToDay(deps: AddFoodDeps, type: DefaultMeal, day: IsoDate, item: NewItem | readonly NewItem[], now: Date = new Date()): Promise<string> {
  const edited = deps.edited === undefined ? editMealFor(type, day) : deps.edited;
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
 * The meal is settled before the first request goes out, its id included when it is a new one (`newId`): the retry sends
 * to that same meal without reading the day again, as the first request may not show there yet.
 */
export async function addFoodToDayWithRetry(
  deps: AddFoodDeps,
  type: DefaultMeal,
  day: IsoDate,
  item: NewItem | readonly NewItem[],
  opts: { isTransient: (e: unknown) => boolean; newId: () => string; wait?: (ms: number) => Promise<void> },
): Promise<string> {
  let sentTo: AddTarget | null = null;
  const at: AddFoodDeps = {
    workspaceId: deps.workspaceId,
    // The same meal on the retry, even if Edit meal was closed in between.
    edited: deps.edited === undefined ? editMealFor(type, day) : deps.edited,
    mealRefs: (d) => (sentTo ? Promise.resolve([]) : deps.mealRefs(d)),
    add: (to, items) => {
      sentTo ??= 'mealId' in to ? to : { ...to, newMealId: opts.newId() };
      return deps.add(sentTo, items);
    },
  };
  try {
    return await addFoodToDay(at, type, day, item);
  } catch (e) {
    if (!opts.isTransient(e)) throw e;
    await (opts.wait ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))))(ADD_RETRY_MS);
    return addFoodToDay(at, type, day, item);
  }
}

/** One add of one food, as it was asked for. `sentTo`: where the first try sent it, null while nothing was sent. */
export type FoodAdd = { food: string; item: NewItem & { key: string }; meal: DefaultMeal; day: IsoDate; sentTo: AddTarget | null };

/**
 * Sends the add, or sends it again (Try again), so the food is in the day once: the database knows a repeat by its key only
 * within one meal, so every try goes to the very meal the first one went to, whatever else was logged since. Only when that
 * meal is gone (`isGone`: deleted, the food with it) is the meal looked up afresh. A new meal may never have been made: Try
 * again reads the day first, and when it is not there the food joins the meal a fresh add would (the same new one if none).
 * A day that can't be read fails the try: nothing is sent.
 */
export async function sendFoodAdd(
  deps: AddFoodDeps & { isTransient: (e: unknown) => boolean; isGone: (e: unknown) => boolean; newId: () => string; wait?: (ms: number) => Promise<void> },
  add: FoodAdd,
): Promise<string> {
  const send = () =>
    addFoodToDayWithRetry(
      {
        workspaceId: deps.workspaceId,
        mealRefs: (day) => (add.sentTo ? Promise.resolve([]) : deps.mealRefs(day)),
        add: (to, item) => {
          add.sentTo ??= to;
          return deps.add(add.sentTo, item);
        },
      },
      add.meal,
      add.day,
      add.item,
      { isTransient: deps.isTransient, newId: deps.newId, ...(deps.wait ? { wait: deps.wait } : {}) },
    );
  // Edit meal can be closed before Try again: its meal is kept from the start.
  const edited = editMealFor(add.meal, add.day);
  if (!add.sentTo && edited) add.sentTo = { mealId: edited };
  if (add.sentTo && !('mealId' in add.sentTo)) {
    const { newMealId } = add.sentTo;
    const refs = await deps.mealRefs(add.day);
    const to = refs.find((m) => m.id === newMealId) ?? pickTargetMeal(add.meal, refs, (at) => mealTypeForTime(at));
    if (to) add.sentTo = { mealId: to.id };
  }
  const again = add.sentTo !== null && 'mealId' in add.sentTo;
  try {
    return await send();
  } catch (e) {
    if (!again || !deps.isGone(e)) throw e;
    add.sentTo = null;
    return send();
  }
}
