// The meal and day chosen on Add a meal, handed to the food detail screen two screens later (route params are
// forwarded by Add food only for the day). Set when Add a meal opens Add food, cleared when Add a meal closes, so a food
// opened from anywhere else keeps the clock-based suggestion.
import { mealTypeForMinutes, type DefaultMeal, type IsoDate } from '@caltracker/shared';

export type FoodTarget = { meal: DefaultMeal; day: IsoDate };

let target: FoodTarget | null = null;

export const setFoodTarget = (t: FoodTarget | null): void => {
  target = t;
};
export const getFoodTarget = (): FoodTarget | null => target;

/** The meal a picked time reads back as (Breakfast / Lunch / Dinner / Snack: the same four names as DefaultMeal). */
export const targetForWhen = (when: { day: IsoDate; minutes: number }): FoodTarget => ({ meal: mealTypeForMinutes(when.minutes), day: when.day });

// "+ Add food" on Edit meal: while that screen is open, a food added to its meal type and day joins that very meal (not the first
// meal of the type), whichever add screen it goes through. Cleared when Edit meal closes.
export type EditMeal = FoodTarget & { mealId: string };
let editMeal: EditMeal | null = null;
export const setEditMeal = (m: EditMeal | null): void => {
  editMeal = m;
};
export const editMealFor = (meal: string, day: IsoDate): string | null => (editMeal && editMeal.meal === meal && editMeal.day === day ? editMeal.mealId : null);
