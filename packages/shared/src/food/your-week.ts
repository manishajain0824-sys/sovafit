// "Your week" (nutrition screen 5): a positive recap of one week, from the plan comparison and the meals logged.
// Pure, no database. Wording stays neutral or positive: a blank day is "Not logged", a swapped meal counts as on plan,
// and free days (nothing planned) are left out of the total. Bars, not pies; no "left to eat" numbers.

import type { IsoDate } from '../dates/dates';
import { MEAL_TYPES, mealTypeOf, type MealType } from './meal-type';
import { planAdherence, type DayComparison } from './meal-plan';

export type WeekMetric = 'kcal' | 'protein' | 'carbs' | 'fat';
export const WEEK_METRICS: readonly WeekMetric[] = ['kcal', 'protein', 'carbs', 'fat'];

export type RecapMeal = { name: string | null; eatenAt: string; mealType?: string | null; eatenOn: IsoDate; kcal: number; protein: number; carbs: number; fat: number };

export type WeekRecap = {
  /** Planned meals logged on plan (as planned or swapped within the plan), out of the planned meals of the week. */
  onPlan: number;
  planned: number;
  /** 0-100 for the ring; 0 when nothing is planned. */
  onPlanPct: number;
  /** Days whose logged protein reached that day's protein goal (days without a goal never count). */
  proteinDays: number;
  /** Days with at least one meal logged. */
  loggedDays: number;
  /** Average kcal over the days with meals logged; null when no day is logged. */
  avgKcal: number | null;
};

export function weekRecap(a: { days: readonly DayComparison[]; meals: readonly RecapMeal[]; proteinGoals: ReadonlyMap<IsoDate, number | null> }): WeekRecap {
  const adh = planAdherence(a.days);
  const onPlan = adh.asPlanned + adh.swapped;
  const byDay = new Map<IsoDate, { kcal: number; protein: number }>();
  for (const m of a.meals) {
    const d = byDay.get(m.eatenOn) ?? { kcal: 0, protein: 0 };
    d.kcal += m.kcal;
    d.protein += m.protein;
    byDay.set(m.eatenOn, d);
  }
  let proteinDays = 0;
  let kcalSum = 0;
  for (const [day, t] of byDay) {
    kcalSum += t.kcal;
    const goal = a.proteinGoals.get(day);
    if (goal != null && goal > 0 && t.protein >= goal) proteinDays++;
  }
  return {
    onPlan,
    planned: adh.plannedSlots,
    onPlanPct: adh.plannedSlots ? Math.round((onPlan / adh.plannedSlots) * 100) : 0,
    proteinDays,
    loggedDays: byDay.size,
    avgKcal: byDay.size ? Math.round(kcalSum / byDay.size) : null,
  };
}

export type MealShare = { slot: MealType; pct: number };

/** The week's `metric` by meal type as whole percentages that add up to 100 (largest remainder); all 0 with nothing logged. */
export function mealShares(meals: readonly RecapMeal[], metric: WeekMetric, timeZone?: string): MealShare[] {
  const totals = new Map<MealType, number>(MEAL_TYPES.map((s) => [s, 0]));
  for (const m of meals) {
    const s = mealTypeOf(m, timeZone);
    totals.set(s, (totals.get(s) ?? 0) + m[metric]);
  }
  const sum = [...totals.values()].reduce((n, v) => n + v, 0);
  if (sum <= 0) return MEAL_TYPES.map((slot) => ({ slot, pct: 0 }));
  const raw = MEAL_TYPES.map((slot) => ({ slot, exact: ((totals.get(slot) ?? 0) / sum) * 100 }));
  const out = raw.map((r) => ({ slot: r.slot, pct: Math.floor(r.exact), frac: r.exact - Math.floor(r.exact) }));
  let left = 100 - out.reduce((n, r) => n + r.pct, 0);
  for (const r of [...out].sort((x, y) => y.frac - x.frac)) {
    if (left <= 0) break;
    r.pct++;
    left--;
  }
  return out.map((r) => ({ slot: r.slot, pct: r.pct }));
}

export type TopFood = { name: string; kcal: number; protein: number; carbs: number; fat: number };

/** Foods (meals grouped by name, any case) with the most of `metric` over the week, largest first; unnamed meals are left out. */
export function topFoods(meals: readonly RecapMeal[], metric: WeekMetric, limit = 3): TopFood[] {
  const by = new Map<string, TopFood>();
  for (const m of meals) {
    const name = m.name?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const f = by.get(key) ?? { name, kcal: 0, protein: 0, carbs: 0, fat: 0 };
    f.kcal += m.kcal;
    f.protein += m.protein;
    f.carbs += m.carbs;
    f.fat += m.fat;
    by.set(key, f);
  }
  return [...by.values()]
    .map((f) => ({ ...f, kcal: Math.round(f.kcal), protein: Math.round(f.protein), carbs: Math.round(f.carbs), fat: Math.round(f.fat) }))
    .sort((a, b) => b[metric] - a[metric] || a.name.localeCompare(b.name))
    .slice(0, limit);
}
