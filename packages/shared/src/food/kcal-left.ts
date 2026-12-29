// Calories and macros left on the coach's meal plan (approved drawing v7, Luis, 28 Dec 2026). The week grid shows only
// the difference from each day's goal; the add-a-meal drawer counts down what is left of the day as the coach types.
// Pure functions, no words: the screens print the numbers.

import type { MealPlanSlot, PlanMacros } from './meal-plan';

/** Planned within 3 % of the goal (either side) "meets" it: the green tick. */
export const KCAL_LEFT_MEETS_SHARE = 0.03;

/** True when something is planned and it is within `share` of a goal above 0. An empty day never meets. */
export function withinShare(planned: number, goal: number, share = KCAL_LEFT_MEETS_SHARE): boolean {
  if (!(goal > 0) || !(planned > 0)) return false;
  return Math.abs(goal - planned) <= goal * share + 1e-9;
}

export type GoalDifference = { kind: 'under' | 'over' | 'meets'; /** Whole number, never negative. */ amount: number };

/** One week-grid row cell: how far the day's planned total is from its goal (blue under, red over, green meets). */
export function goalDifference(planned: number, goal: number): GoalDifference {
  const d = goal - planned;
  const amount = Math.round(Math.abs(d)) || 0;
  if (withinShare(planned, goal)) return { kind: 'meets', amount };
  return { kind: d < 0 ? 'over' : 'under', amount };
}

export type MealLeftInput = {
  /** The day's goal; grams null when the client has no gram goal (calories only). */
  goal: { kcal: number; protein: number | null; carbs: number | null; fat: number | null };
  /** The meal being added to. */
  slot: MealPlanSlot;
  /** Each meal of the day with its counted total; null = empty. */
  meals: ReadonlyArray<{ slot: MealPlanSlot; total: PlanMacros | null }>;
  /** What is being typed for this meal (not added yet); null = nothing. */
  typed: PlanMacros | null;
};

export type MealLeft = {
  /** kcal left of the day after what is planned and typed; negative when over. */
  kcal: number;
  /** Grams left (whole numbers); null when that goal is not set. */
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  /** Share of the goal already planned (0-1), and the typed share on top; together never more than 1. */
  usedShare: number;
  typedShare: number;
  /** The meals that already have something, in day order, with their kcal ("breakfast 350"). */
  filled: Array<{ slot: MealPlanSlot; kcal: number }>;
  /** Something is typed: the line reads "After this lunch". */
  afterThis: boolean;
  /** Meals still empty (this one too, unless something is typed for it). */
  emptyMeals: number;
  /** kcal left split over the empty meals, to the nearest 5; null when no meal is empty or nothing is left. */
  aboutEach: number | null;
};

const ROUND_EACH = 5;

/** The drawer's top box: what is left of the day's goal for the meal being added to. */
export function mealLeft(o: MealLeftInput): MealLeft {
  const typed = o.typed ?? { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const sum = (k: keyof PlanMacros) => o.meals.reduce((s, m) => s + (m.total ? m.total[k] : 0), 0);
  const left = (g: number | null, k: keyof PlanMacros) => (g === null ? null : Math.round(g - sum(k) - typed[k]) || 0);
  const kcal = left(o.goal.kcal, 'kcal') ?? 0;
  const afterThis = typed.kcal > 0;
  const emptyMeals = o.meals.filter((m) => m.total === null && !(afterThis && m.slot === o.slot)).length;
  const g = o.goal.kcal;
  const usedShare = g > 0 ? Math.min(1, Math.max(0, sum('kcal') / g)) : 0;
  const typedShare = g > 0 ? Math.min(1 - usedShare, Math.max(0, typed.kcal / g)) : 0;
  return {
    kcal,
    protein: left(o.goal.protein, 'protein'),
    carbs: left(o.goal.carbs, 'carbs'),
    fat: left(o.goal.fat, 'fat'),
    usedShare,
    typedShare,
    filled: o.meals.flatMap((m) => (m.total ? [{ slot: m.slot, kcal: m.total.kcal }] : [])),
    afterThis,
    emptyMeals,
    aboutEach: emptyMeals > 0 && kcal > 0 ? Math.round(kcal / emptyMeals / ROUND_EACH) * ROUND_EACH : null,
  };
}
