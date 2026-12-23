// The Food tab's meal cards: one per Breakfast / Lunch / Dinner / Snack, each with what was logged and its kcal.
import { MEAL_TYPES, mealTypeOf, type MealType } from './meal-type';
import type { MealMacros } from './food';

export type GroupableMeal = { id: string; name: string | null; eatenAt: string; mealType?: string | null; macros: MealMacros };
export type MealGroup<T extends GroupableMeal> = { type: MealType; meals: T[]; calories: number };

/**
 * All four meal types in order (empty ones included, so each can show its + button), meals sorted by time.
 * Rounding rule: the day total is the rounded sum (as dailyTotals does), so each group's kcal is its floor and the kcal
 * left over go, one each, to the groups with the largest fractions (ties: the earlier meal). The pills then always add
 * up to the ring's eaten figure.
 */
export function mealGroups<T extends GroupableMeal>(meals: readonly T[], timeZone?: string): MealGroup<T>[] {
  const sorted = [...meals].sort((a, b) => a.eatenAt.localeCompare(b.eatenAt));
  const groups = MEAL_TYPES.map((type) => {
    const inType = sorted.filter((x) => mealTypeOf(x, timeZone) === type);
    return { type, meals: inType, raw: inType.reduce((s, x) => s + (x.macros.calories ?? 0), 0) };
  });
  const floors = groups.map((g) => Math.floor(g.raw + 1e-9));
  let extra = Math.round(groups.reduce((s, g) => s + g.raw, 0)) - floors.reduce((a, b) => a + b, 0);
  const byFraction = groups.map((g, i) => i).sort((a, b) => groups[b]!.raw - floors[b]! - (groups[a]!.raw - floors[a]!) || a - b);
  for (const i of byFraction) {
    if (extra <= 0) break;
    floors[i]! += 1;
    extra -= 1;
  }
  return groups.map((g, i) => ({ type: g.type, meals: g.meals, calories: floors[i]! }));
}
