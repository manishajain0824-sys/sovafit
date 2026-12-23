// New meal plan (Version 24): the coach's Weekly plan inputs of the builder page, and what Save sends for them.
// Every number and sentence comes from packages/shared (plan-day-targets.ts, week-plan.ts); nothing is recomputed here.
import { addDays, DAY_FLOOR_KCAL, WEEK_PLAN_MAX_GRAMS, ZIGZAG_MAX_HIGH_DAYS, type IsoDate, type WeekPlan } from '@caltracker/shared';

export type WeekInputs = { pattern: 'linear' | 'zigzag'; highDays: number[]; extra: { protein: string; carbs: string; fat: string } };

/** Frame 1: a new plan opens on Zigzag with Sat + Sun higher and an extra of 25 P / 50 C / 10 F. */
export const DEFAULT_WEEK_INPUTS: WeekInputs = { pattern: 'zigzag', highDays: [6, 7], extra: { protein: '25', carbs: '50', fat: '10' } };

/** The inputs a plan shows for her weekly plan (read only or the starting point); Training / rest has none, the defaults stay. */
export function inputsFromPlan(plan: WeekPlan, fallback: WeekInputs): WeekInputs {
  if (plan.pattern === 'zigzag') {
    return { pattern: 'zigzag', highDays: [...plan.highDays].sort((a, b) => a - b), extra: { protein: String(plan.extra.protein), carbs: String(plan.extra.carbs), fat: String(plan.extra.fat) } };
  }
  return { ...fallback, pattern: 'linear' };
}

const grams = (s: string): number => (s.trim() === '' ? 0 : /^\d+$/.test(s.trim()) ? Number(s.trim()) : Number.NaN);

/** The inputs as the client week plan logic reads them. A bad extra (not digits) becomes NaN, which validateWeekPlan refuses. */
export function toWeekPlan(i: WeekInputs): WeekPlan {
  if (i.pattern === 'linear') return { pattern: 'linear' };
  return { pattern: 'zigzag', highDays: [...i.highDays].sort((a, b) => a - b), extra: { protein: grams(i.extra.protein), carbs: grams(i.extra.carbs), fat: grams(i.extra.fat) } };
}

/** Tap a day target: a lower day becomes higher, a higher day becomes lower again. A 4th day is allowed so the error can show. */
export function toggleHighDay(days: readonly number[], day: number): number[] {
  return days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b);
}

/** Digits only in an extra field (answers: "digits only"). */
export const digitsOnly = (s: string): string => s.replace(/\D/g, '').slice(0, 4);

/** The Daily calories field of a template: digits and commas while typing; empty = null (allowed, no day targets). */
export function parseDailyKcal(s: string): number | null {
  const t = s.replace(/[,\s]/g, '');
  return /^\d+$/.test(t) && Number(t) > 0 ? Number(t) : null;
}

export type DayTargetsPayload = { pattern: 'linear' | 'zigzag'; high_days: number[]; extra: { protein: number; carbs: number; fat: number }; daily_kcal: number | null };

/**
 * What Save sends as `day_targets` of save_meal_plan. `undefined` = leave the key out (the server keeps what was saved);
 * `{}` = save no day targets; otherwise the coach's inputs (never frozen numbers).
 * - 2 or more clients, one client with no goal, or her own plan unchanged: `{}` (answer 7, frames 2, 13, 17a).
 * - Below the minimum (box open): keep what was saved (absent) on an existing plan, `{}` on a new one (answer 4).
 */
export function dayTargetsForSave(o: {
  clientCount: number;
  inputs: WeekInputs;
  dailyKcal: number | null;
  /** A single client with a goal, or null when she has none. */
  clientHasGoal: boolean;
  matchesHers: boolean;
  belowMinimumOpen: boolean;
  hadSavedInputs: boolean;
  /** Zigzag is off (goal or Daily calories under the minimum): save Linear, never the raw picks. */
  zigzagOff?: boolean;
}): DayTargetsPayload | Record<string, never> | undefined {
  if (o.belowMinimumOpen) return o.hadSavedInputs ? undefined : {};
  if (o.clientCount >= 2) return {};
  if (o.clientCount === 1 && (!o.clientHasGoal || o.matchesHers)) return {};
  const p = toWeekPlan(o.zigzagOff ? { ...o.inputs, pattern: 'linear' } : o.inputs);
  const daily = o.clientCount === 0 ? o.dailyKcal : null;
  if (p.pattern === 'linear') return { pattern: 'linear', high_days: [], extra: { protein: 0, carbs: 0, fat: 0 }, daily_kcal: daily };
  if (p.pattern !== 'zigzag') return {};
  return { pattern: 'zigzag', high_days: [...p.highDays], extra: { ...p.extra }, daily_kcal: daily };
}

/** The server's own check of what the page sends (the database re-checks it too). */
export function dayTargetsValid(p: DayTargetsPayload | Record<string, never> | undefined): boolean {
  if (p === undefined || Object.keys(p).length === 0) return true;
  const t = p as DayTargetsPayload;
  const int = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
  if (t.daily_kcal !== null && !(int(t.daily_kcal) && t.daily_kcal >= 1 && t.daily_kcal <= 20000)) return false;
  if (t.pattern === 'linear') return true;
  if (t.pattern !== 'zigzag') return false;
  const days = new Set(t.high_days);
  if (days.size !== t.high_days.length || days.size < 1 || days.size > ZIGZAG_MAX_HIGH_DAYS || ![...days].every((d) => int(d) && d >= 1 && d <= 7)) return false;
  const e = [t.extra?.protein, t.extra?.carbs, t.extra?.fat];
  return e.every((n) => int(n) && n >= 0 && n <= WEEK_PLAN_MAX_GRAMS) && e.some((n) => n !== 0);
}

/** The Save button words: Save plan / Save and assign to Priya / Save and assign to 2 clients. */
export function saveLabel(clientFirstNames: readonly string[]): string {
  if (clientFirstNames.length === 0) return 'Save plan';
  if (clientFirstNames.length === 1) return `Save and assign to ${clientFirstNames[0]}`;
  return `Save and assign to ${clientFirstNames.length} clients`;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** "Tue 22 Dec" (the Starts field) and the last day of the run, "Mon 18 Jan" (4 weeks from 22 Dec). */
export function shortDate(iso: IsoDate): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[(d.getUTCDay() + 6) % 7]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
export const runsTo = (startsOn: IsoDate, weeks: number): string => shortDate(addDays(startsOn, weeks * 7 - 1));

export const MINIMUM_KCAL = DAY_FLOOR_KCAL;

/** The saved choices of a plan version (day_targets of the plan's current version) as the page's inputs; null = nothing saved or unreadable. */
export function inputsFromSaved(dt: unknown): { inputs: WeekInputs; dailyText: string | null } | null {
  if (typeof dt !== 'object' || dt === null) return null;
  const t = dt as DayTargetsPayload;
  if (!dayTargetsValid(t)) return null;
  if (Object.keys(t).length === 0) return null;
  return {
    inputs: { pattern: t.pattern, highDays: [...t.high_days].sort((a, b) => a - b), extra: { protein: String(t.extra.protein), carbs: String(t.extra.carbs), fat: String(t.extra.fat) } },
    dailyText: t.daily_kcal === null ? null : t.daily_kcal.toLocaleString('en-US'),
  };
}

export const RUN_WEEK_CHOICES = [1, 2, 3, 4, 6, 8, 12, 26] as const;
/** A client's current run of this plan (active, not yet over). */
export type PlanRun = { clientId: string; startsOn: IsoDate; endsOn: IsoDate };

/**
 * Edit mode, clients already on the plan (Luis, 22 Dec): Starts = today, or the latest start when one is still in the future;
 * Runs for = the weeks left on the current run (from Starts) rounded UP to the next listed value; several clients: the longest.
 */
export function prefillRun(runs: readonly PlanRun[], today: IsoDate): { startsOn: IsoDate; runWeeks: number } | null {
  if (runs.length === 0) return null;
  const startsOn = runs.reduce<IsoDate>((m, r) => (r.startsOn > m ? r.startsOn : m), today);
  const dayMs = 86400000;
  const left = Math.max(...runs.map((r) => Math.ceil((Date.parse(`${r.endsOn}T00:00:00Z`) - Date.parse(`${startsOn}T00:00:00Z`)) / dayMs + 1)));
  const weeks = Math.max(1, Math.ceil(left / 7));
  return { startsOn, runWeeks: RUN_WEEK_CHOICES.find((n) => n >= weeks) ?? 26 };
}

/**
 * Who Save assigns in edit mode (S2): clients added in this edit always; clients already on the plan only when the plan's
 * content changed (new meals, cycle or day targets) or the coach touched Starts / Runs for. A name or note only save leaves them alone.
 */
export function idsToAssign(o: { pickedIds: readonly string[]; existingIds: readonly string[]; contentChanged: boolean; datesTouched: boolean }): string[] {
  const again = o.contentChanged || o.datesTouched;
  return o.pickedIds.filter((id) => !o.existingIds.includes(id) || again);
}
