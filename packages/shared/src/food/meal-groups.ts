// The Food tab's meal cards: one per Breakfast / Lunch / Dinner / Snack, each with what was logged and its kcal.
import { MEAL_TYPES, mealTypeForTime, type MealType } from './meal-type';
import type { MealMacros } from './food';

export type GroupableMeal = { id: string; name: string | null; eatenAt: string; macros: MealMacros };
export type MealGroup<T extends GroupableMeal> = { type: MealType; meals: T[]; calories: number };

/** All four meal types in order (empty ones included, so each can show its + button), meals sorted by time. */
export function mealGroups<T extends GroupableMeal>(meals: readonly T[], timeZone?: string): MealGroup<T>[] {
  const sorted = [...meals].sort((a, b) => a.eatenAt.localeCompare(b.eatenAt));
  return MEAL_TYPES.map((type) => {
    const inType = sorted.filter((x) => mealTypeForTime(x.eatenAt, timeZone) === type);
    return { type, meals: inType, calories: inType.reduce((s, x) => s + (x.macros.calories ?? 0), 0) };
  });
}
