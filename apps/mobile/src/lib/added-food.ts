import { dailyTotals, nutrientsOf, sumNutrients, type IsoDate, type MealMacros } from '@caltracker/shared';
import type { FoodDay } from './food-logic';
import type { MealRecord } from './food-queue';

/** A food the server just took: the meal it went to, whether that meal is new, and the food as it was shown. */
export type AddedFood = {
  mealId: string;
  target: { mealId: string } | { workspaceId: string; eatenAt: string; eatenOn: IsoDate };
  food: { name: string; macros: MealMacros };
};

/**
 * The days with a food just added already in its meal, so the meal screen can open before the day is read again (P2, MJ
 * 24 Dec 2026). The read that follows replaces it. Null when the phone doesn't know the day (not read yet, or its
 * read failed: the total would miss the other meals) or the whole meal (an old copy, a typed meal without foods): the caller
 * waits for the read then. The meal form starts from what is here, so it must never start without the meal's own name.
 */
export function withAddedFood(days: Readonly<Record<IsoDate, FoodDay>>, day: IsoDate, { mealId, target, food }: AddedFood): Record<IsoDate, FoodDay> | null {
  const d = days[day] as FoodDay | undefined;
  if (!d || d.status === 'loading' || d.status === 'failed') return null;
  const known = d.meals.find((m) => m.id === mealId);
  const name = food.name.trim();
  if ('mealId' in target) {
    if (d.status !== 'ready' || !known || known.hasItems !== true) return null;
    const { calories, protein, carbs, fat } = dailyTotals([known.macros, food.macros]);
    const next: MealRecord = {
      ...known,
      macros: { calories, protein, carbs, fat },
      ...(known.foodNames ? { foodNames: [...known.foodNames, name] } : {}),
      ...(known.foodKcals ? { foodKcals: [...known.foodKcals, food.macros.calories] } : {}),
      // The new food's five numbers are not known here: what the meal had counts as "at least" until the read.
      ...(known.nutrients ? { nutrients: sumNutrients([known.nutrients, nutrientsOf(null)]) } : {}),
    };
    return { ...days, [day]: { ...d, meals: d.meals.map((m) => (m.id === mealId ? next : m)) } };
  }
  if (known) return { ...days };
  // As the database makes it: no name, note or meal type (the meal is read back from its time).
  const made: MealRecord = {
    id: mealId,
    workspaceId: target.workspaceId,
    eatenAt: target.eatenAt,
    eatenOn: target.eatenOn,
    name: null,
    note: '',
    macros: food.macros,
    photo: null,
    coachMealId: null,
    hasItems: true,
    foodNames: [name],
    foodKcals: [food.macros.calories],
    mealType: null,
  };
  return { ...days, [day]: { ...d, meals: [...d.meals, made] } };
}

type Days = Record<IsoDate, FoodDay>;

/** Puts the food in and reads the day again behind it; false (nothing put, no read started) when the caller must wait for the read. */
export function putAdded(store: { days: Days; setDays: (change: (d: Days) => Days) => void; loadDay: (day: IsoDate) => Promise<void> }, day: IsoDate, added: AddedFood): boolean {
  if (!withAddedFood(store.days, day, added)) return false;
  store.setDays((d) => withAddedFood(d, day, added) ?? d);
  void store.loadDay(day);
  return true;
}
