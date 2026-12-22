import { KCAL_PER_GRAM } from './food';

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

/** The grams of a day must be worth between this share and this multiple of its kcal (the SQL function enforces the same). */
export const WEEK_MACRO_KCAL_MIN_SHARE = 0.5;
export const WEEK_MACRO_KCAL_MAX_SHARE = 2;

/**
 * One weekday of a per-day plan: its kcal and whether the coach marked it a higher day (the flag, not kcal, is what counts).
 * With the grams given they are checked against the kcal (4/4/9 kcal per gram).
 */
export type WeekDay = { kcal: number; higher: boolean; protein?: number; carbs?: number; fat?: number };

export type WeekDaysCheck =
  | { ok: true }
  | { ok: false; code: 'bad_number' }
  | { ok: false; code: 'macros_off_kcal'; days: number[] }
  | { ok: false; code: 'below_floor'; days: number[]; floor: number }
  | { ok: false; code: 'too_many_higher_days'; days: number[]; max: number }
  | { ok: false; code: 'week_total_changed'; total: number; expected: number };

/** `days` are the 7 weekdays Monday first; `days` in a failure are ISO weekdays (1 = Monday). */
export function checkWeekDays(days: readonly WeekDay[], dailyGoalKcal: number, floorKcal: number): WeekDaysCheck {
  if (![dailyGoalKcal, floorKcal].every(Number.isFinite)) return { ok: false, code: 'bad_number' };
  const grams = (d: WeekDay) => [d.protein, d.carbs, d.fat].filter((g): g is number => g !== undefined);
  if (days.some((d) => !Number.isFinite(d.kcal) || grams(d).some((g) => !Number.isFinite(g) || g < 0))) return { ok: false, code: 'bad_number' };
  const under = days.flatMap((d, i) => (d.kcal < floorKcal ? [i + 1] : []));
  if (under.length > 0) return { ok: false, code: 'below_floor', days: under, floor: floorKcal };
  const off = days.flatMap((d, i) => {
    if (d.protein === undefined || d.carbs === undefined || d.fat === undefined) return [];
    const k = d.protein * KCAL_PER_GRAM.protein + d.carbs * KCAL_PER_GRAM.carbs + d.fat * KCAL_PER_GRAM.fat;
    return k < d.kcal * WEEK_MACRO_KCAL_MIN_SHARE || k > d.kcal * WEEK_MACRO_KCAL_MAX_SHARE ? [i + 1] : [];
  });
  if (off.length > 0) return { ok: false, code: 'macros_off_kcal', days: off };
  const higher = days.flatMap((d, i) => (d.higher ? [i + 1] : []));
  if (higher.length > WEEK_MAX_HIGHER_DAYS) return { ok: false, code: 'too_many_higher_days', days: higher, max: WEEK_MAX_HIGHER_DAYS };
  const total = days.reduce((a, d) => a + d.kcal, 0);
  const expected = dailyGoalKcal * 7;
  if (Math.abs(total - expected) > WEEK_TOTAL_TOLERANCE_KCAL) return { ok: false, code: 'week_total_changed', total, expected };
  return { ok: true };
}
