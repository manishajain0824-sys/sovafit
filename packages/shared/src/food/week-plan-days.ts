// Per-day weekly plan (coach web): the week's kcal total is fixed (7 x the daily goal); a typed day's difference is
// spread over the other six days. The database (save_nutrition_week_plan_days) re-checks the same rules.

/** Rounding slack allowed on the week total (same value as the SQL function). */
export const WEEK_TOTAL_TOLERANCE_KCAL = 7;

/** Sets day `index` (0 = Monday) to `kcal`; the other six share the change evenly, whole kcal, remainder to the earliest days. */
export function giveBackEvenly(days: readonly number[], index: number, kcal: number): number[] {
  const total = days.reduce((a, b) => a + b, 0);
  const rest = total - kcal;
  const n = days.length - 1;
  const base = Math.floor(rest / n);
  let extra = rest - base * n;
  return days.map((d, i) => {
    if (i === index) return kcal;
    const v = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra -= 1;
    return v;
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
