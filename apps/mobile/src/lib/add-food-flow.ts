// "Add to <meal>" for one food, with the server calls injected so the rules are unit tested (add-food-flow.test.ts):
// an existing meal of that type on the day that already holds items takes the food; otherwise a new meal is made at the
// time that type is read back from (whenFor), so the meal chosen is the meal shown.
import { mealTypeForTime, pickTargetMeal, type DefaultMeal, type IsoDate, type MealRef } from '@caltracker/shared';
import type { NewItem } from './food-items-api';
import { mealInstant, whenFor } from './food-logic';

export type AddFoodDeps = {
  workspaceId: string;
  mealRefs: (day: IsoDate) => Promise<MealRef[]>;
  add: (
    target: { mealId: string } | { workspaceId: string; eatenAt: string; eatenOn: IsoDate },
    item: NewItem,
  ) => Promise<string>;
};

/** Adds the item to `type` on `day`; returns the id of the meal it went to. */
export async function addFoodToDay(deps: AddFoodDeps, type: DefaultMeal, day: IsoDate, item: NewItem, now: Date = new Date()): Promise<string> {
  const refs = await deps.mealRefs(day);
  const existing = pickTargetMeal(type, refs, (at) => mealTypeForTime(at));
  if (existing) return deps.add({ mealId: existing.id }, item);
  const when = whenFor(type, day, now);
  return deps.add({ workspaceId: deps.workspaceId, eatenAt: mealInstant(when.day, when.minutes), eatenOn: when.day }, item);
}
