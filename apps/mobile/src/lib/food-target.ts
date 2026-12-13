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
