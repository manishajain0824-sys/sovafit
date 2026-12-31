// N3 client view of the coach's weekly plan (mobile Food tab and Today). Pure. With no plan in effect every function
// returns the base targets untouched, so a client without a plan sees exactly what they saw before N3.
// Read-only: the client never edits the plan (Luis #3). No over / under hints or praise here (PR5).

import { addDays, startOfWeek, type IsoDate } from '../dates/dates';
import { formatPlainWeekday } from '../dates/format';
import type { NutritionGoal } from '../nutrition/macro-calculator';
import { onTrackWindow } from './day-feedback';
import type { MacroTargets, MealMacros } from './food';
import { tempGoalOn, type TempGoal } from './temp-goal';
import { DAY_FLOOR_KCAL, dayTargets, manualHighWeekdays, resolveWeekPlan, type DayKind, type HighDaysFrom, type WeekPattern, type WeekPlan } from './week-plan';

/** One saved plan: it applies from `effectiveFrom` until the next one starts. */
export type WeekPlanRecord = { effectiveFrom: IsoDate; plan: WeekPlan };

type Num = number | string | null;
/** The nutrition_week_plans columns the client reads (numeric columns may arrive as strings). */
export type WeekPlanDbRow = {
  effective_from: string;
  pattern: string;
  high_days: number[] | null;
  extra_protein_g: Num;
  extra_carbs_g: Num;
  extra_fat_g: Num;
  train_protein_g: Num;
  train_carbs_g: Num;
  train_fat_g: Num;
  rest_protein_g: Num;
  rest_carbs_g: Num;
  rest_fat_g: Num;
  training_calories: Num;
  training_protein_g: Num;
  training_carbs_g: Num;
  training_fat_g: Num;
  rest_calories: Num;
  rest_override_protein_g: Num;
  rest_override_carbs_g: Num;
  rest_override_fat_g: Num;
  /** E3 columns; absent on a row from before them = 'weekdays'. */
  high_days_from?: string | null;
  manual_high_dates?: string[] | null;
};

export const WEEK_PLAN_DB_COLUMNS =
  'effective_from, pattern, high_days, extra_protein_g, extra_carbs_g, extra_fat_g, train_protein_g, train_carbs_g, train_fat_g, rest_protein_g, rest_carbs_g, rest_fat_g, training_calories, training_protein_g, training_carbs_g, training_fat_g, rest_calories, rest_override_protein_g, rest_override_carbs_g, rest_override_fat_g, high_days_from, manual_high_dates';

const n = (v: Num): number | null => (v === null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const grams = (p: Num, c: Num, f: Num) => {
  const [a, b, d] = [n(p), n(c), n(f)];
  return a === null || b === null || d === null ? null : { protein: a, carbs: b, fat: d };
};
const whole = (cal: Num, p: Num, c: Num, f: Num): NutritionGoal | null => {
  const g = grams(p, c, f);
  const k = n(cal);
  return g && k !== null ? { calories: k, ...g } : null;
};

/** A saved row as a plan; null when the row cannot be read (the caller then ignores it). */
export function weekPlanRecordOf(r: WeekPlanDbRow): WeekPlanRecord | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.effective_from)) return null;
  const at = (plan: WeekPlan): WeekPlanRecord => ({ effectiveFrom: r.effective_from, plan });
  if (r.pattern === 'linear') return at({ pattern: 'linear' });
  if (r.pattern === 'zigzag') {
    const extra = grams(r.extra_protein_g, r.extra_carbs_g, r.extra_fat_g);
    if (!Array.isArray(r.high_days) || r.high_days.length === 0 || !extra) return null;
    const from: HighDaysFrom = r.high_days_from === 'scheduled' || r.high_days_from === 'manual' ? r.high_days_from : 'weekdays';
    const highDays = r.high_days.map(Number);
    if (from === 'weekdays') return at({ pattern: 'zigzag', highDays, extra });
    const manual = (r.manual_high_dates ?? []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
    return at({ pattern: 'zigzag', highDays, extra, highDaysFrom: from, ...(from === 'manual' ? { manualHighDates: manual } : {}) });
  }
  if (r.pattern === 'training_rest') {
    const train = grams(r.train_protein_g, r.train_carbs_g, r.train_fat_g);
    const rest = grams(r.rest_protein_g, r.rest_carbs_g, r.rest_fat_g);
    if (!train || !rest) return null;
    const training = whole(r.training_calories, r.training_protein_g, r.training_carbs_g, r.training_fat_g);
    const restT = whole(r.rest_calories, r.rest_override_protein_g, r.rest_override_carbs_g, r.rest_override_fat_g);
    const overrides = { ...(training ? { training } : {}), ...(restT ? { rest: restT } : {}) };
    return at({ pattern: 'training_rest', train, rest, ...(training || restT ? { overrides } : {}) });
  }
  return null;
}

const LINEAR: WeekPlan = { pattern: 'linear' };

/** The record in effect on `day` (the newest starting on or before it), or null. */
function recordOn(records: readonly WeekPlanRecord[], day: IsoDate): WeekPlanRecord | null {
  let best: WeekPlanRecord | null = null;
  for (const r of records) if (r.effectiveFrom <= day && (!best || r.effectiveFrom > best.effectiveFrom)) best = r;
  return best;
}

/** The plan in effect on `day`; none = Linear (today's behaviour). */
export function planOn(records: readonly WeekPlanRecord[], day: IsoDate): WeekPlan {
  return recordOn(records, day)?.plan ?? LINEAR;
}

/** The client's floor: 1,200 kcal, or the coach's own higher minimum (N1 min_calories). */
export function clientFloorKcal(minCalories: number | null): number {
  return Math.max(DAY_FLOOR_KCAL, minCalories !== null && Number.isFinite(minCalories) ? minCalories : 0);
}

const goalOf = (t: MacroTargets | null): NutritionGoal | null =>
  t && t.calories !== null && t.protein !== null && t.carbs !== null && t.fat !== null ? { calories: t.calories, protein: t.protein, carbs: t.carbs, fat: t.fat } : null;

export type DayTargetView = {
  /** The day's targets (the base targets themselves when no plan applies). */
  targets: MacroTargets | null;
  /** null = no plan applies (no chip). */
  kind: DayKind | null;
  /** Why a higher day is higher: the coach picked this week's dates ('manual') or a workout is scheduled ('scheduled'); null otherwise. */
  highSource: 'scheduled' | 'manual' | null;
  /** Only on a day of a temporary calorie week: the coach's label and its last day. */
  stretch?: { label: string | null; endsOn: IsoDate };
};

/** E8: short client lines about a higher day. Neutral, no cause, no advice (checked against the banned words in a test). */
export const HIGH_DAY_TEXT = {
  scheduled: 'Higher day: a workout is scheduled.',
  manual: 'Higher day, chosen by your coach.',
  weekPlan: 'Higher day in your weekly plan.',
} as const;

/**
 * One day's targets for the client. `trainingDays` = dates with a scheduled workout, null while unknown (offline with
 * no saved copy): a Training / rest day then keeps the base targets rather than guess. Never throws.
 *
 * This is the one rule for "the goal of a day" (the database twin is private.temp_goal_day). On a day of a temporary
 * calorie week (`temps`) the stretch's own goal and pattern apply instead of the normal ones, and the coach's number is
 * never lifted to the floor: they saw the warning and saved it.
 */
export function dayTargetView(
  base: MacroTargets | null,
  records: readonly WeekPlanRecord[],
  day: IsoDate,
  trainingDays: ReadonlySet<IsoDate> | null,
  temps: readonly TempGoal[] = [],
): DayTargetView {
  const temp = tempGoalOn(temps, day);
  if (!temp) return planDayView(base, planOn(records, day), day, trainingDays);
  return { ...planDayView(temp.targets, temp.plan, day, trainingDays), stretch: { label: temp.label, endsOn: temp.endsOn } };
}

/**
 * The lowest day's kcal of a stretch, for the coach's "below the minimum" warning (save_nutrition_temp_goal answers the
 * same number as lowest_kcal). Fixed weekdays: over the days the stretch really has. Workout days: a week can have up to
 * three, so the lowest day beside three. Null without the grams a zigzag needs.
 */
export function tempGoalLowestKcal(t: TempGoal): number | null {
  const kcal = t.targets.calories;
  if (kcal === null || t.plan.pattern !== 'zigzag') return kcal;
  const base = goalOf(t.targets);
  if (!base) return null;
  const scheduled = t.plan.highDaysFrom === 'scheduled';
  const plan: WeekPlan = { pattern: 'zigzag', highDays: scheduled ? [1, 2, 3] : t.plan.highDays, extra: t.plan.extra };
  // Workout days: the first lower day after Mon to Wed. The kcal that do not divide evenly come off the first lower days,
  // so Thursday is the lowest one.
  const first = scheduled ? addDays(startOfWeek(t.startsOn), 3) : t.startsOn;
  const last = scheduled ? first : t.endsOn;
  try {
    let low = Infinity;
    for (let d = first, i = 0; d <= last && i < 7; d = addDays(d, 1), i++) low = Math.min(low, dayTargets(base, plan, d, false).calories);
    return Number.isFinite(low) ? low : null;
  } catch {
    return null;
  }
}

function planDayView(base: MacroTargets | null, set: WeekPlan, day: IsoDate, trainingDays: ReadonlySet<IsoDate> | null): DayTargetView {
  const same: DayTargetView = { targets: base, kind: null, highSource: null };
  const goal = goalOf(base);
  if (set.pattern === 'linear' || !goal) return same;
  if (set.pattern === 'training_rest' && trainingDays === null) return same;
  // The same resolver as the coach's web view (E2): scheduled / manual high days become that week's weekdays.
  if (set.pattern === 'zigzag' && set.highDaysFrom === 'scheduled' && trainingDays === null) return same;
  const plan = resolveWeekPlan(set, day, trainingDays ?? new Set());
  if (plan.pattern === 'linear') return same;
  try {
    const t = dayTargets(goal, plan, day, trainingDays?.has(day) ?? false);
    const manual = set.pattern === 'zigzag' && set.highDaysFrom === 'manual' && manualHighWeekdays(set.manualHighDates ?? [], day).length > 0;
    const dated = set.pattern === 'zigzag' && (set.highDaysFrom === 'scheduled' || set.highDaysFrom === 'manual');
    const highSource = t.kind !== 'higher' ? null : manual ? 'manual' : dated ? 'scheduled' : null;
    return { targets: { calories: t.calories, protein: t.protein, carbs: t.carbs, fat: t.fat }, kind: t.kind, highSource };
  } catch {
    return same;
  }
}

/** Kcal eaten per day. A day with meals but no kcal entered is present with null (logged, no number). */
export function kcalByDay(meals: ReadonlyArray<{ eatenOn: IsoDate; macros: MealMacros }>): Map<IsoDate, number | null> {
  const out = new Map<IsoDate, number | null>();
  for (const m of meals) {
    const prev = out.get(m.eatenOn) ?? null;
    const k = m.macros.calories;
    out.set(m.eatenOn, k === null || !Number.isFinite(k) ? prev : (prev ?? 0) + k);
  }
  return out;
}

/**
 * upcoming / today: not judged. unknown: before the history kept on the phone. not_logged: a past day with no meal
 * ("Not logged", never 0 kcal). below_floor: a past day under the floor. on_track: within 100 kcal or 5%. logged: any
 * other logged day (no over / under judgement until the goal-aware hints ship).
 */
export type WeekRowStatus = 'upcoming' | 'today' | 'unknown' | 'not_logged' | 'below_floor' | 'on_track' | 'logged';

export const DAY_STATUS_LABELS: Record<'not_logged' | 'below_floor' | 'on_track', string> = {
  not_logged: 'Not logged',
  below_floor: 'Under your daily minimum',
  on_track: 'On track',
};

export type WeekRow = {
  date: IsoDate;
  dow: string;
  kind: DayKind | null;
  target: number | null;
  eaten: number | null;
  status: WeekRowStatus;
};

export type WeekView = {
  monday: IsoDate;
  /** The pattern in effect on the selected day (or the latest one in the week). */
  pattern: WeekPattern;
  /** When that plan started, if it started this week or earlier. */
  planFrom: IsoDate | null;
  rows: WeekRow[];
  weekTarget: number;
  /** Kcal logged on days up to today. */
  loggedSoFar: number;
  daysLogged: number;
  /** Days of this week up to and including today (7 for a past week). */
  daysSoFar: number;
  floor: number;
  /** False when a weekly plan or temporary calorie week puts a day of this week under the floor: "each day stays at" is then not true. */
  floorHolds: boolean;
};

/** The Mon-Sun week holding `day`. Null when no plan (other than Linear) applies on any day of that week. */
export function weekView(a: {
  base: MacroTargets | null;
  records: readonly WeekPlanRecord[];
  day: IsoDate;
  today: IsoDate;
  trainingDays: ReadonlySet<IsoDate> | null;
  kcalByDay: ReadonlyMap<IsoDate, number | null>;
  /** The first day whose meals the phone knows; earlier days are "unknown". */
  knownFrom: IsoDate;
  floor: number;
  temps?: readonly TempGoal[];
}): WeekView | null {
  const temps = a.temps ?? [];
  const monday = startOfWeek(a.day);
  const dates = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const views = dates.map((d) => dayTargetView(a.base, a.records, d, a.trainingDays, temps));
  if (views.every((v) => v.kind === null)) return null;
  // A day the coach set under the minimum (weekly plan or temporary calorie week): it is what she asked for.
  const underFloor = (v: DayTargetView) => (v.stretch !== undefined || v.kind !== null) && (v.targets?.calories ?? a.floor) < a.floor;
  const rows: WeekRow[] = dates.map((date, i) => {
    const v = views[i]!;
    const target = v.targets?.calories ?? null;
    const has = a.kcalByDay.has(date);
    const eaten = has ? (a.kcalByDay.get(date) ?? null) : null;
    let status: WeekRowStatus;
    if (date > a.today) status = 'upcoming';
    else if (date === a.today) status = 'today';
    else if (date < a.knownFrom) status = 'unknown';
    else if (!has) status = 'not_logged';
    else if (eaten === null) status = 'logged';
    // A day the coach set under the floor is only read against its own target.
    else if (eaten < a.floor && !underFloor(v)) status = 'below_floor';
    else if (target !== null && Math.abs(eaten - target) <= onTrackWindow(target)) status = 'on_track';
    else status = 'logged';
    return { date, dow: formatPlainWeekday(date), kind: v.kind ?? 'standard', target, eaten, status };
  });
  const pivot = a.day < monday ? monday : a.day;
  const asRecord = (t: TempGoal | null | undefined) => (t ? { effectiveFrom: t.startsOn, plan: t.plan } : null);
  // No plan on the selected day or by Sunday: the week card shows because of a stretch, so the latest one that is not Linear names it.
  const rec =
    asRecord(tempGoalOn(temps, pivot)) ??
    recordOn(a.records, pivot) ??
    recordOn(a.records, dates[6]!) ??
    asRecord([...dates].reverse().map((d) => tempGoalOn(temps, d)).find((t) => t && t.plan.pattern !== 'linear'));
  const pattern = (rec?.plan.pattern ?? 'linear');
  const sofar = rows.filter((r) => r.date <= a.today);
  const logged = sofar.filter((r) => a.kcalByDay.has(r.date));
  return {
    monday,
    pattern,
    planFrom: rec?.effectiveFrom ?? null,
    rows,
    weekTarget: rows.reduce((s, r) => s + (r.target ?? 0), 0),
    loggedSoFar: logged.reduce((s, r) => s + (r.eaten ?? 0), 0),
    daysLogged: logged.length,
    daysSoFar: sofar.length,
    floor: a.floor,
    floorHolds: !views.some(underFloor),
  };
}
