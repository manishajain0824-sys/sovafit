// Per-day weekly plan (coach web): the week's kcal total is fixed (7 x the daily goal); a typed day's difference is
// spread over the other six days. The database (save_nutrition_week_plan_days) re-checks the same rules.

/** Rounding slack allowed on the week total (same value as the SQL function). */
export const WEEK_TOTAL_TOLERANCE_KCAL = 7;

/**
 * Sets day `index` (0 = Monday) to `kcal`; each of the other six gives back an equal share of the change (it keeps its own
 * shape: a higher day stays above a lower one), whole kcal, the remainder going to the earliest days. The total never moves.
 */
export function giveBackEvenly(days: readonly number[], index: number, kcal: number): number[] {
  const cur = days[index] ?? 0;
  const diff = kcal - cur;
  const n = days.length - 1;
  const share = Math.trunc(diff / n);
  let rem = Math.abs(diff - share * n);
  const step = diff < 0 ? -1 : 1;
  return days.map((d, i) => {
    if (i === index) return kcal;
    const extra = rem > 0 ? step : 0;
    if (rem > 0) rem -= 1;
    return d - share - extra;
  });
}

export type WeekDaysCheck =
  | { ok: true }
  | { ok: false; code: 'below_floor'; days: number[]; floor: number }
  | { ok: false; code: 'week_total_changed'; total: number; expected: number };

/** `days` are 7 kcal values Monday first; `days` in a failure are ISO weekdays (1 = Monday). */
export function checkWeekDays(days: readonly number[], dailyGoalKcal: number, floorKcal: number): WeekDaysCheck {
  const under = days.flatMap((d, i) => (d < floorKcal ? [i + 1] : []));
  if (under.length > 0) return { ok: false, code: 'below_floor', days: under, floor: floorKcal };
  const total = days.reduce((a, b) => a + b, 0);
  const expected = dailyGoalKcal * 7;
  if (Math.abs(total - expected) > WEEK_TOTAL_TOLERANCE_KCAL) return { ok: false, code: 'week_total_changed', total, expected };
  return { ok: true };
}

export type DayMacros = { calories: number; protein: number; carbs: number; fat: number };

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Calories of grams: 4 / 4 / 9 per gram of protein / carbs / fat. */
export const kcalOfMacros = (m: { protein: number; carbs: number; fat: number }): number => Math.round(4 * m.protein + 4 * m.carbs + 9 * m.fat);

/** The same day at a new calorie number: protein, carbs and fat keep their ratio (grams to one decimal). */
export function macrosForKcal(d: DayMacros, kcal: number): DayMacros {
  const f = d.calories > 0 ? kcal / d.calories : 0;
  return { calories: kcal, protein: round1(d.protein * f), carbs: round1(d.carbs * f), fat: round1(d.fat * f) };
}

export type SetDayResult =
  | { ok: true; days: DayMacros[] }
  | { ok: false; code: 'day_below_floor' | 'others_below_floor'; days: number[]; floor: number };

/**
 * The coach types a day (`change`: calories, or any of protein / carbs / fat; typed grams set the calories). The week total
 * stays fixed: the other six days share the difference evenly and keep their macro ratio. A day under `floor` blocks the
 * change (`days` are ISO weekdays, 1 = Monday).
 */
export function setDayTarget(days: readonly DayMacros[], index: number, change: Partial<DayMacros>, floor: number): SetDayResult {
  const cur = days[index];
  if (!cur) return { ok: false, code: 'day_below_floor', days: [], floor };
  const grams = { protein: change.protein ?? cur.protein, carbs: change.carbs ?? cur.carbs, fat: change.fat ?? cur.fat };
  const typedGrams = change.protein !== undefined || change.carbs !== undefined || change.fat !== undefined;
  const typedKcal = change.calories === undefined;
  const kcal = change.calories ?? (typedGrams ? kcalOfMacros(grams) : cur.calories);
  const kcals = giveBackEvenly(days.map((d) => d.calories), index, kcal);
  const under = kcals.flatMap((k, i) => (k < floor ? [i + 1] : []));
  if (under.length > 0) {
    const others = under.filter((d) => d !== index + 1);
    return others.length > 0 ? { ok: false, code: 'others_below_floor', days: others, floor } : { ok: false, code: 'day_below_floor', days: under, floor };
  }
  const out = days.map((d, i) => {
    const k = kcals[i] ?? d.calories;
    if (i !== index) return macrosForKcal(d, k);
    return typedGrams && typedKcal ? { calories: k, ...grams } : macrosForKcal(cur, k);
  });
  return { ok: true, days: out };
}

/**
 * `plan` is the week the pattern gives now (after a Higher / Lower flip); `typed` holds the days the coach typed (index to day).
 * Typed days stay as typed; the untyped days take the difference to `weekTotal` evenly and keep their macro ratio.
 * Fails (`days` = ISO weekdays) when an untyped day would fall under `floor`.
 */
export function reshareUntyped(
  plan: readonly DayMacros[],
  typed: ReadonlyMap<number, DayMacros>,
  weekTotal: number,
  floor: number,
): { ok: true; days: DayMacros[] } | { ok: false; days: number[]; floor: number } {
  const free = plan.flatMap((_, i) => (typed.has(i) ? [] : [i]));
  const typedSum = [...typed.values()].reduce((a, d) => a + d.calories, 0);
  const freeSum = free.reduce((a, i) => a + plan[i]!.calories, 0);
  const diff = Math.round(weekTotal - typedSum - freeSum);
  const n = free.length;
  const share = n > 0 ? Math.trunc(diff / n) : 0;
  let rem = n > 0 ? Math.abs(diff - share * n) : 0;
  const step = diff < 0 ? -1 : 1;
  const days = plan.map((d, i) => {
    const t = typed.get(i);
    if (t) return t;
    const extra = rem > 0 ? step : 0;
    if (rem > 0) rem -= 1;
    return macrosForKcal(d, Math.round(d.calories) + share + extra);
  });
  const under = days.flatMap((d, i) => (d.calories < floor ? [i + 1] : []));
  return under.length > 0 ? { ok: false, days: under, floor } : { ok: true, days };
}
