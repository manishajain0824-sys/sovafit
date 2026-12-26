// New meal plan (Version 24): the coach's Weekly plan inputs of the builder page, and what Save sends for them.
// Every number and sentence comes from packages/shared (plan-day-targets.ts, week-plan.ts); nothing is recomputed here.
import { addDays, DAY_FLOOR_KCAL, WEEK_PLAN_MAX_GRAMS, ZIGZAG_MAX_HIGH_DAYS, type HighDaysFrom, type IsoDate, type WeekPlan } from '@caltracker/shared';

/** `highDaysFrom` / `manualHighDates` carry a client's scheduled or manual higher days through unchanged (only set when hers has them). */
export type WeekInputs = { pattern: 'linear' | 'zigzag'; highDays: number[]; extra: { protein: string; carbs: string; fat: string }; highDaysFrom?: HighDaysFrom; manualHighDates?: IsoDate[] };

/** Frame 1: a new plan opens on Zigzag with Sat + Sun higher and an extra of 25 P / 50 C / 10 F. */
export const DEFAULT_WEEK_INPUTS: WeekInputs = { pattern: 'zigzag', highDays: [6, 7], extra: { protein: '25', carbs: '50', fat: '10' } };

/** The inputs a plan shows for her weekly plan (read only or the starting point); Training / rest has none, the defaults stay. */
export function inputsFromPlan(plan: WeekPlan, fallback: WeekInputs): WeekInputs {
  if (plan.pattern === 'zigzag') {
    return {
      pattern: 'zigzag',
      highDays: [...plan.highDays].sort((a, b) => a - b),
      extra: { protein: String(plan.extra.protein), carbs: String(plan.extra.carbs), fat: String(plan.extra.fat) },
      ...(plan.highDaysFrom === 'scheduled' || plan.highDaysFrom === 'manual' ? { highDaysFrom: plan.highDaysFrom } : {}),
      ...(plan.highDaysFrom === 'manual' && plan.manualHighDates ? { manualHighDates: [...plan.manualHighDates] } : {}),
    };
  }
  return { ...fallback, pattern: 'linear' };
}

/** Grams as typed: whole numbers, or one decimal (the Nutrition tab allows 12.5 g). Anything else is NaN, which validateWeekPlan refuses. */
const grams = (s: string): number => (s.trim() === '' ? 0 : /^\d+(\.\d)?$/.test(s.trim()) ? Number(s.trim()) : Number.NaN);

/** The inputs as the client week plan logic reads them. A bad extra (not digits) becomes NaN, which validateWeekPlan refuses. */
export function toWeekPlan(i: WeekInputs): WeekPlan {
  if (i.pattern === 'linear') return { pattern: 'linear' };
  return {
    pattern: 'zigzag',
    highDays: [...i.highDays].sort((a, b) => a - b),
    extra: { protein: grams(i.extra.protein), carbs: grams(i.extra.carbs), fat: grams(i.extra.fat) },
    ...(i.highDaysFrom ? { highDaysFrom: i.highDaysFrom } : {}),
    ...(i.manualHighDates ? { manualHighDates: [...i.manualHighDates] } : {}),
  };
}

/** Tap a day target: a lower day becomes higher, a higher day becomes lower again. A 4th day is allowed so the error can show. */
export function toggleHighDay(days: readonly number[], day: number): number[] {
  return days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b);
}

/**
 * The coach taps a day. A scheduled or manual week turns into fixed weekdays, starting from the days on screen (`shownHigher`),
 * so the tap changes only that day.
 */
export function tapHighDay(i: WeekInputs, day: number, shownHigher: readonly number[]): WeekInputs {
  const base = i.highDaysFrom ? shownHigher : i.highDays;
  // 18b: a 4th higher day is not added (the page greys that day's switch and says so); taking one off is always allowed.
  if (!base.includes(day) && base.length >= ZIGZAG_MAX_HIGH_DAYS) return i;
  return { pattern: i.pattern, extra: i.extra, highDays: toggleHighDay(base, day) };
}

/** Digits only in an extra field (answers: "digits only"). */
export const digitsOnly = (s: string): string => s.replace(/\D/g, '').slice(0, 4);

/** An extra field while typing: digits with at most one decimal point and one decimal digit ("12.5" stays "12.5"; cutting to "2.5" stays "2.5"). */
export function gramsText(s: string): string {
  const t = s.replace(/[^\d.]/g, '');
  const dot = t.indexOf('.');
  if (dot === -1) return t.slice(0, 3);
  return `${t.slice(0, dot).slice(0, 3)}.${t.slice(dot + 1).replace(/\./g, '').slice(0, 1)}`;
}

/** The Daily calories field of a template: digits and commas while typing; empty = null (allowed, no day targets). */
export function parseDailyKcal(s: string): number | null {
  const t = s.replace(/[,\s]/g, '');
  return /^\d+$/.test(t) && Number(t) > 0 ? Number(t) : null;
}

/** What the database stores (save_meal_plan): Linear carries only `pattern` and `daily_kcal`; high_days and extra are Zigzag only (22023 otherwise). */
export type DayTargetsPayload =
  | { pattern: 'linear'; daily_kcal: number | null }
  | { pattern: 'zigzag'; high_days: number[]; extra: { protein: number; carbs: number; fat: number }; daily_kcal: number | null };
/** The database stops at 10,000 kcal. */
export const DAILY_KCAL_MAX = 10000;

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
  if (p.pattern === 'linear') return { pattern: 'linear', daily_kcal: daily };
  if (p.pattern !== 'zigzag') return {};
  return { pattern: 'zigzag', high_days: [...p.highDays], extra: { ...p.extra }, daily_kcal: daily };
}

/** The server's own check of what the page sends (the database re-checks it too). */
export function dayTargetsValid(p: DayTargetsPayload | Record<string, never> | undefined): boolean {
  if (p === undefined || Object.keys(p).length === 0) return true;
  const t = p as Record<string, unknown>;
  const int = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
  const kcal = t.daily_kcal;
  if (kcal !== undefined && kcal !== null && !(int(kcal) && kcal >= 1 && kcal <= DAILY_KCAL_MAX)) return false;
  if (t.pattern === 'linear') return !('high_days' in t) && !('extra' in t);
  if (t.pattern !== 'zigzag' || !Array.isArray(t.high_days)) return false;
  return zigzagValid(t as Extract<DayTargetsPayload, { pattern: 'zigzag' }>);
}

function zigzagValid(t: Extract<DayTargetsPayload, { pattern: 'zigzag' }>): boolean {
  const int = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);
  // The database takes any number from 0 to 300 for an extra (12.5 g is fine).
  const grams = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  const days = new Set(t.high_days);
  if (days.size !== t.high_days.length || days.size < 1 || days.size > ZIGZAG_MAX_HIGH_DAYS || ![...days].every((d) => int(d) && d >= 1 && d <= 7)) return false;
  const e = [t.extra?.protein, t.extra?.carbs, t.extra?.fat];
  return e.every((n) => grams(n) && n >= 0 && n <= WEEK_PLAN_MAX_GRAMS) && e.some((n) => n !== 0);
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
/** True for a real YYYY-MM-DD date (a cleared or half-typed Starts field is not). */
export const validIsoDate = (s: string): s is IsoDate => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
/** "Mon 18 Jan", or an empty string while Starts is cleared. */
export const runsTo = (startsOn: IsoDate, weeks: number): string => (validIsoDate(startsOn) ? shortDate(addDays(startsOn, weeks * 7 - 1)) : '');

export const MINIMUM_KCAL = DAY_FLOOR_KCAL;

/** The saved choices of a plan version (day_targets of the plan's current version) as the page's inputs; null = nothing saved or unreadable. */
export function inputsFromSaved(dt: unknown): { inputs: WeekInputs; dailyText: string | null } | null {
  if (typeof dt !== 'object' || dt === null) return null;
  const t = dt as DayTargetsPayload;
  if (!dayTargetsValid(t)) return null;
  if (Object.keys(t).length === 0) return null;
  const dailyText = t.daily_kcal == null ? null : t.daily_kcal.toLocaleString('en-US');
  // A saved Linear row has no high_days or extra: Zigzag's own picks stay at the defaults for when the coach switches back.
  if (t.pattern === 'linear') return { inputs: { ...DEFAULT_WEEK_INPUTS, pattern: 'linear' }, dailyText };
  return {
    inputs: { pattern: 'zigzag', highDays: [...t.high_days].sort((a, b) => a - b), extra: { protein: String(t.extra.protein), carbs: String(t.extra.carbs), fat: String(t.extra.fat) } },
    dailyText,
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
