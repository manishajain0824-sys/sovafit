// Per-day weekly plan (coach web): the week's kcal total is fixed (7 x the daily goal); a typed day's difference is
// spread over the other six days. The database (save_nutrition_week_plan_days) re-checks the same rules.

/** Rounding slack allowed on the week total (same value as the SQL function). */
export const WEEK_TOTAL_TOLERANCE_KCAL = 7;

/** Most days that may be above the daily goal (the SQL function enforces the same). */
export const WEEK_MAX_HIGHER_DAYS = 3;

/**
 * Sets day `index` (0 = Monday) to `kcal`. Only the CHANGE is spread: it is shared evenly (whole kcal, remainder to the
 * earliest days) over the untyped days; days the coach already typed (`typed[i]`) stay as they are. If every other day is
 * typed, the change is shared over all of them. The week total never changes.
 */
export function giveBackEvenly(days: readonly number[], index: number, kcal: number, typed: readonly boolean[] = []): number[] {
  const others = days.map((_, i) => i).filter((i) => i !== index);
  const free = others.filter((i) => !typed[i]);
  const targets = new Set(free.length > 0 ? free : others);
  const share = (days[index] ?? 0) - kcal; // goes to the targets
  const n = targets.size;
  const base = Math.floor(share / n);
  let extra = share - base * n;
  return days.map((d, i) => {
    if (i === index) return kcal;
    if (!targets.has(i)) return d;
    const v = d + base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra -= 1;
    return v;
  });
}

/** One weekday of a per-day plan: its kcal and whether the coach marked it a higher day (the flag, not kcal, is what counts). */
export type WeekDay = { kcal: number; higher: boolean };

export type WeekDaysCheck =
  | { ok: true }
  | { ok: false; code: 'below_floor'; days: number[]; floor: number }
  | { ok: false; code: 'too_many_higher_days'; days: number[]; max: number }
  | { ok: false; code: 'week_total_changed'; total: number; expected: number };

/** `days` are the 7 weekdays Monday first; `days` in a failure are ISO weekdays (1 = Monday). */
export function checkWeekDays(days: readonly WeekDay[], dailyGoalKcal: number, floorKcal: number): WeekDaysCheck {
  const under = days.flatMap((d, i) => (d.kcal < floorKcal ? [i + 1] : []));
  if (under.length > 0) return { ok: false, code: 'below_floor', days: under, floor: floorKcal };
  const higher = days.flatMap((d, i) => (d.higher ? [i + 1] : []));
  if (higher.length > WEEK_MAX_HIGHER_DAYS) return { ok: false, code: 'too_many_higher_days', days: higher, max: WEEK_MAX_HIGHER_DAYS };
  const total = days.reduce((a, d) => a + d.kcal, 0);
  const expected = dailyGoalKcal * 7;
  if (Math.abs(total - expected) > WEEK_TOTAL_TOLERANCE_KCAL) return { ok: false, code: 'week_total_changed', total, expected };
  return { ok: true };
}
