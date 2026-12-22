import { afterEach, describe, expect, it, vi } from 'vitest';
import { mealTypeOf, type IsoDate } from '@caltracker/shared';
import { addFoodToDay } from './add-food-flow';
import { addStartWhen } from './food-logic';
import { editMealFor, setEditMeal, targetForWhen } from './food-target';

// Edit meal > "+ Add food" > Recent "+": the whole chain with the real functions (meal.tsx addFood, add.tsx start + target,
// addFoodToDay). Whatever the meal's own time reads as, the food must join THAT meal.
const today = '2026-12-22' as IsoDate;
const at = (h: number, m = 0) => new Date(2026, 11, 22, h, m);
const item = { versionId: 'v', servingLabel: 'g', quantity: 100 };

async function addFromEditMeal(eatenAt: Date, now: Date, mealType?: string) {
  const add = vi.fn<(t: unknown, i: unknown) => Promise<string>>(() => Promise.resolve('x'));
  const refs = [{ id: 'other-breakfast', eatenAt: at(8).toISOString(), hasItems: true }];
  const d = { workspaceId: 'ws', mealRefs: () => Promise.resolve(refs), add };
  // meal.tsx addFood()
  const target = { meal: mealTypeOf({ eatenAt: eatenAt.toISOString(), mealType }), day: today };
  setEditMeal({ ...target, mealId: 'edited' });
  // add.tsx: starts from the route params, target = targetForWhen(when)
  const when = addStartWhen({ day: target.day, meal: target.meal }, today, now);
  const t = targetForWhen(when ?? { day: today, minutes: now.getHours() * 60 + now.getMinutes() });
  await addFoodToDay(d, t.meal, t.day, item, now);
  return { call: add.mock.calls[0]?.[0], t, editFor: editMealFor(t.meal, t.day) };
}

afterEach(() => setEditMeal(null));

describe('adding from Edit meal joins that meal', () => {
  it.each([
    ['a plan Lunch eaten at 10:40, opened at 10:40', at(10, 40), at(10, 40)],
    ['a plan Lunch eaten at 12:30, opened at 10:40', at(12, 30), at(10, 40)],
    ['a meal eaten at 15:30 (Snack), opened at 10:40', at(15, 30), at(10, 40)],
    ['a meal eaten at 22:30 (Snack), opened at 22:40', at(22, 30), at(22, 40)],
    ['a meal eaten at 11:00 exactly, opened at 10:59', at(11, 0), at(10, 59)],
  ])('%s', async (_n, eatenAt, now) => {
    const r = await addFromEditMeal(eatenAt, now);
    expect(r.call).toEqual({ mealId: 'edited' });
  });

  it('a plan Lunch stored as lunch at 10:40 shows Lunch, not Breakfast, and the food joins it', async () => {
    const r = await addFromEditMeal(at(10, 40), at(10, 40), 'lunch');
    expect(r.t.meal).toBe('Lunch');
    expect(r.call).toEqual({ mealId: 'edited' });
  });
});
