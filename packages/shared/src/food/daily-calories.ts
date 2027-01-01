// Weekly plan: the daily calories themselves moved on the page. Protein stays; carbs and fat share the change in their
// ratio. Also the recommended range and the ends of that level. Pure, no database.

import { KCAL_PER_LB, SAFE_GAIN_PCT_PER_WEEK, type MacroGrams, type NutritionGoal } from '../nutrition/macro-calculator';
import { KG_PER_LB } from '../units/units';
import { KCAL_PER_GRAM } from './food';
import { LEVEL_STEP_KCAL } from './week-level';
import { WEEK_PLAN_MAX_GRAMS, zigzagSplit } from './week-plan';

/** What nutrition_targets can hold. */
export const GOAL_MAX_KCAL = 10000;
export const GOAL_MAX_GRAMS = 1000;

const WEEK: readonly number[] = [1, 2, 3, 4, 5, 6, 7];
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * The goal at `kcal`, worked out from `from` (always the same starting goal during a drag, so going back gives exactly the
 * old grams). Whole grams of carbs and fat; with no carbs and no fat only the calories change.
 */
export function goalAtKcal(from: NutritionGoal, kcal: number): NutritionGoal {
  const calories = clamp(Math.round(kcal), 0, GOAL_MAX_KCAL);
  if (calories === from.calories) return { ...from };
  const pool = KCAL_PER_GRAM.carbs * from.carbs + KCAL_PER_GRAM.fat * from.fat;
  if (pool <= 0) return { ...from, calories };
  const times = Math.max(0, 1 + (calories - from.calories) / pool);
  const grams = (g: number) => clamp(Math.round(g * times), 0, GOAL_MAX_GRAMS);
  return { calories, protein: from.protein, carbs: grams(from.carbs), fat: grams(from.fat) };
}

/** The goal with typed grams: the calories follow the grams changed against `from` (4 / 4 / 9). */
export function goalWithGrams(from: NutritionGoal, grams: MacroGrams): NutritionGoal {
  const moved =
    KCAL_PER_GRAM.protein * (grams.protein - from.protein) + KCAL_PER_GRAM.carbs * (grams.carbs - from.carbs) + KCAL_PER_GRAM.fat * (grams.fat - from.fat);
  return { calories: clamp(Math.round(from.calories + moved), 0, GOAL_MAX_KCAL), protein: grams.protein, carbs: grams.carbs, fat: grams.fat };
}

export const sameGoal = (a: NutritionGoal, b: NutritionGoal): boolean =>
  a.calories === b.calories && a.protein === b.protein && a.carbs === b.carbs && a.fat === b.fat;

export type RecommendedRange = { lowest: number; highest: number | null };

/** Highest = maintenance plus the kcal a day of gaining SAFE_GAIN_PCT_PER_WEEK of body weight a week; null when unknown. */
export function recommendedRange(p: { floor: number; maintenance: number | null; weightKg: number | null }): RecommendedRange {
  if (!p.maintenance || !p.weightKg || p.maintenance <= 0 || p.weightKg <= 0) return { lowest: p.floor, highest: null };
  const lbPerWeek = ((p.weightKg / KG_PER_LB) * SAFE_GAIN_PCT_PER_WEEK) / 100;
  const highest = Math.round(p.maintenance + (lbPerWeek * KCAL_PER_LB) / 7);
  return { lowest: p.floor, highest: highest > p.floor ? highest : null };
}

export type DailyLimits = { min: number; max: number };

/**
 * The ends of the daily-calories level. Top: 300 g of carbs over `from` (the week plan's gram limit), or the recommended
 * highest when that is more. Bottom: the lowest at which every lower day keeps 0 g or more, with `extra` on `higherDays` days.
 */
export function dailyLimits(from: NutritionGoal, extra: MacroGrams, higherDays: number, highest: number | null): DailyLimits {
  const max = Math.min(GOAL_MAX_KCAL, Math.max(from.calories + WEEK_PLAN_MAX_GRAMS * KCAL_PER_GRAM.carbs, highest ?? 0));
  const days = WEEK.slice(WEEK.length - clamp(Math.round(higherDays), 1, 3));
  const pool = KCAL_PER_GRAM.carbs * from.carbs + KCAL_PER_GRAM.fat * from.fat;
  const fits = (kcal: number) =>
    kcal >= from.calories - pool &&
    Object.values(zigzagSplit(goalAtKcal(from, kcal), days, extra)).every((d) => d.protein >= 0 && d.carbs >= 0 && d.fat >= 0 && d.calories >= 0);
  if (!fits(from.calories)) return { min: from.calories, max };
  // Whole-gram rounding makes `fits` flip a few kcal around the edge, so walk down only while every number fits.
  let min = from.calories;
  while (min > 0 && fits(min - 1)) min--;
  return { min, max };
}

/** One minus (-1) or plus (1) tap: exactly 10 kcal, stopping at the ends. */
export function dailyStep(kcal: number, dir: 1 | -1, ends: DailyLimits): number {
  if (dir === 1) return Math.max(kcal, Math.min(ends.max, kcal + LEVEL_STEP_KCAL));
  return Math.min(kcal, Math.max(ends.min, kcal - LEVEL_STEP_KCAL));
}
