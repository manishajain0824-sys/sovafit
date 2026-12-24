// N3 weekly pattern: the coach's Linear / Zigzag / Training-rest plan turned into a target for each day. Pure, no
// database. Every day keeps at least the floor kcal; a Zigzag week adds up to exactly 7 x the base daily goal.

import { addDays, isoWeekday, startOfWeek, type IsoDate } from '../dates/dates';
import { KCAL_PER_GRAM } from './food';
import { MACRO_GRAM_KEYS, type MacroGramKey, type MacroGrams, type NutritionGoal } from '../nutrition/macro-calculator';

export const WEEK_PATTERNS = ['linear', 'zigzag', 'training_rest'] as const;
export type WeekPattern = (typeof WEEK_PATTERNS)[number];
export const WEEK_PATTERN_LABELS: Record<WeekPattern, string> = { linear: 'Linear', zigzag: 'Zigzag', training_rest: 'Training / rest' };

/** Lowest kcal any planned day may have (the hard floor in the plan). */
export const DAY_FLOOR_KCAL = 1200;
export const ZIGZAG_MAX_HIGH_DAYS = 3;
/** Most grams of one macro a coach may add on a higher day (zigzag) or add/cut per day kind (training / rest). */
export const WEEK_PLAN_MAX_GRAMS = 300;
/** A higher day more than this share above the base goal gets a warning (not an error). */
export const HIGHER_DAY_WARN_SHARE = 0.5;

export type IsoWeekday = ReturnType<typeof isoWeekday>;
export type DayKind = 'standard' | 'higher' | 'lower' | 'training' | 'rest';
export const DAY_KIND_LABELS: Record<DayKind, string> = {
  standard: 'Linear day',
  higher: 'Higher day',
  lower: 'Lower day',
  training: 'Training day',
  rest: 'Rest day',
};

export type LinearPlan = { pattern: 'linear' };
/** `extra` is the grams added on each higher day; the lower days give the same grams back between them. */
export type HighDaysFrom = 'weekdays' | 'scheduled' | 'manual';
/**
 * `highDaysFrom` (E2, default 'weekdays' = the fixed `highDays`, exactly as before): with 'scheduled' the higher days
 * are that ISO week's distinct scheduled workout dates (earliest `ZIGZAG_MAX_HIGH_DAYS`), see `resolveWeekPlan`.
 * `highDays` stays stored as the fallback for old phone builds and offline caches.
 */
export type ZigzagPlan = { pattern: 'zigzag'; highDays: readonly number[]; extra: MacroGrams; highDaysFrom?: HighDaysFrom; manualHighDates?: readonly IsoDate[] };
/** `train` and `rest` are grams added to (or cut from) the base; `overrides` replace a kind's target outright. */
export type TrainingRestPlan = {
  pattern: 'training_rest';
  train: MacroGrams;
  rest: MacroGrams;
  overrides?: { training?: NutritionGoal; rest?: NutritionGoal };
};
export type WeekPlan = LinearPlan | ZigzagPlan | TrainingRestPlan;

export type DayTarget = NutritionGoal & { kind: DayKind; floorApplied: boolean };
export type WeekDayTarget = DayTarget & { date: IsoDate };
export type WeekTargets = {
  days: WeekDayTarget[];
  totalCalories: number;
  /** 7 x the base daily kcal. */
  baseWeekCalories: number;
  /** True when the week adds up to exactly 7 x the base kcal (always so for Linear and a valid Zigzag). */
  balanced: boolean;
};

const WEEKDAYS: readonly IsoWeekday[] = [1, 2, 3, 4, 5, 6, 7];
const tenths = (g: number) => Math.round(g * 10);

/**
 * Kcal of a set of grams, whole kcal, an exact half rounded up like private.week_plan_kcal in the database. The inner
 * rounding removes the floating-point error first (38.4 P + 13.7 C + 2.9 F is 234.5, which JS adds up to just under it).
 */
export function gramsKcal(g: MacroGrams): number {
  const kcal = g.protein * KCAL_PER_GRAM.protein + g.carbs * KCAL_PER_GRAM.carbs + g.fat * KCAL_PER_GRAM.fat;
  return Math.round(Math.round(kcal * 1e6) / 1e6);
}

/** Valid, sorted, de-duplicated ISO weekdays (1 = Mon ... 7 = Sun). */
export function normalizeHighDays(days: readonly number[]): IsoWeekday[] {
  return WEEKDAYS.filter((d) => days.includes(d));
}

/** Share `total` whole units over `n` slots; the first `total % n` slots get one more. Exact, non-negative total. */
function share(total: number, n: number, i: number): number {
  return Math.floor(total / n) + (i < total % n ? 1 : 0);
}

const goalOf = (g: NutritionGoal): NutritionGoal => ({ calories: g.calories, protein: g.protein, carbs: g.carbs, fat: g.fat });

/**
 * The target of each weekday for a zigzag plan. Higher days get base + extra; the lower days drop by the same total
 * in equal shares, the remainder (0.1 g / 1 kcal steps) going to the earliest lower days (Monday first), so the
 * week's kcal and grams are exactly 7 x base. With no valid higher day every day is the base.
 */
export function zigzagSplit(base: NutritionGoal, highDays: readonly number[], extra: MacroGrams): Record<IsoWeekday, NutritionGoal> {
  const high = normalizeHighDays(highDays);
  const low = WEEKDAYS.filter((d) => !high.includes(d));
  const out = {} as Record<IsoWeekday, NutritionGoal>;
  if (high.length === 0 || low.length === 0) {
    for (const d of WEEKDAYS) out[d] = goalOf(base);
    return out;
  }
  const add: MacroGrams = {
    protein: Math.max(0, extra.protein),
    carbs: Math.max(0, extra.carbs),
    fat: Math.max(0, extra.fat),
  };
  const extraKcal = gramsKcal(add);
  for (const d of high) {
    out[d] = {
      calories: base.calories + extraKcal,
      protein: base.protein + add.protein,
      carbs: base.carbs + add.carbs,
      fat: base.fat + add.fat,
    };
  }
  low.forEach((d, i) => {
    const row = goalOf(base);
    row.calories = base.calories - share(extraKcal * high.length, low.length, i);
    for (const k of MACRO_GRAM_KEYS) row[k] = (tenths(base[k]) - share(tenths(add[k]) * high.length, low.length, i)) / 10;
    out[d] = row;
  });
  return out;
}

function addGrams(base: NutritionGoal, delta: MacroGrams): NutritionGoal {
  return {
    calories: base.calories + gramsKcal(delta),
    protein: base.protein + delta.protein,
    carbs: base.carbs + delta.carbs,
    fat: base.fat + delta.fat,
  };
}

function rawTarget(base: NutritionGoal, plan: WeekPlan, date: IsoDate, isTraining: boolean): { goal: NutritionGoal; kind: DayKind } {
  if (plan.pattern === 'zigzag') {
    const wd = isoWeekday(date);
    const high = normalizeHighDays(plan.highDays).includes(wd);
    const split = zigzagSplit(base, plan.highDays, plan.extra);
    const valid = normalizeHighDays(plan.highDays).length > 0 && normalizeHighDays(plan.highDays).length < 7;
    return { goal: split[wd], kind: !valid ? 'standard' : high ? 'higher' : 'lower' };
  }
  if (plan.pattern === 'training_rest') {
    const o = isTraining ? plan.overrides?.training : plan.overrides?.rest;
    return { goal: o ? goalOf(o) : addGrams(base, isTraining ? plan.train : plan.rest), kind: isTraining ? 'training' : 'rest' };
  }
  return { goal: goalOf(base), kind: 'standard' };
}

const finiteNonNeg = (n: number) => Number.isFinite(n) && n >= 0;
const goalOk = (g: NutritionGoal) => finiteNonNeg(g.calories) && MACRO_GRAM_KEYS.every((k) => finiteNonNeg(g[k]));
const gramsFinite = (g: MacroGrams) => MACRO_GRAM_KEYS.every((k) => Number.isFinite(g[k]));

/** True when every number in the inputs is finite, and goals, overrides and zigzag extras are not negative. */
export function weekPlanInputsOk(base: NutritionGoal, plan: WeekPlan, floorKcal: number = DAY_FLOOR_KCAL): boolean {
  if (!goalOk(base) || !finiteNonNeg(floorKcal)) return false;
  if (plan.pattern === 'zigzag') return plan.highDays.every(Number.isFinite) && gramsFinite(plan.extra) && MACRO_GRAM_KEYS.every((k) => plan.extra[k] >= 0);
  if (plan.pattern === 'training_rest') {
    const o = plan.overrides;
    return gramsFinite(plan.train) && gramsFinite(plan.rest) && (!o?.training || goalOk(o.training)) && (!o?.rest || goalOk(o.rest));
  }
  return true;
}

/**
 * The macro targets for one date. `isTraining` = the client has a workout scheduled that day (only used by the
 * training / rest pattern). Under a plan, calories never go below `floorKcal` (floorApplied says it was lifted).
 */
export function dayTargets(
  base: NutritionGoal,
  plan: WeekPlan,
  date: IsoDate,
  isTraining: boolean,
  floorKcal: number = DAY_FLOOR_KCAL,
): DayTarget {
  if (!weekPlanInputsOk(base, plan, floorKcal)) throw new RangeError('dayTargets: inputs must be finite and not negative');
  const { goal, kind } = rawTarget(base, plan, date, isTraining);
  // A goal lowered under a saved plan can push a macro under zero: never show or log a negative target.
  const g: NutritionGoal = { calories: goal.calories, protein: Math.max(0, goal.protein), carbs: Math.max(0, goal.carbs), fat: Math.max(0, goal.fat) };
  if (plan.pattern === 'linear' || g.calories >= floorKcal) return { ...g, kind, floorApplied: false };
  return { ...g, calories: floorKcal, kind, floorApplied: true };
}

/** The set of dates with a scheduled workout (program or one-off). */
export function trainingDaySet(scheduledOn: readonly IsoDate[]): Set<IsoDate> {
  return new Set(scheduledOn);
}

/** ISO weekdays of the distinct scheduled dates inside the week of `date`, earliest first, at most `cap`. */
export function scheduledHighDays(scheduledOn: Iterable<IsoDate>, date: IsoDate, cap: number = ZIGZAG_MAX_HIGH_DAYS): IsoWeekday[] {
  const monday = startOfWeek(date);
  const sunday = addDays(monday, 6);
  const inWeek = [...new Set(scheduledOn)].filter((d) => d >= monday && d <= sunday).sort();
  return inWeek.slice(0, cap).map((d) => isoWeekday(d));
}

/** ISO weekdays of the distinct manually chosen dates inside the week of `date`, earliest first, at most `cap`. */
export function manualHighWeekdays(manualOn: Iterable<IsoDate>, date: IsoDate, cap: number = ZIGZAG_MAX_HIGH_DAYS): IsoWeekday[] {
  return scheduledHighDays(manualOn, date, cap);
}

/** Coach-chosen high dates may start this week and reach this many weeks ahead (Q5b). */
export const MANUAL_HIGH_DAYS_MAX_WEEKS_AHEAD = 8;
/** Last allowed manual high date, in days after this week's Monday (8 whole weeks after the current one). The database uses the same 62. */
export const MANUAL_HIGH_DAYS_LAST_OFFSET = 7 * (MANUAL_HIGH_DAYS_MAX_WEEKS_AHEAD + 1) - 1;
export type ManualHighDatesIssue = 'duplicate' | 'out_of_range' | 'too_many_in_week';

/** Why a set of manual high dates cannot be saved, or null: no duplicates, this week .. 8 weeks ahead, max 3 per week. */
export function manualHighDatesIssue(dates: readonly IsoDate[], today: IsoDate): ManualHighDatesIssue | null {
  if (new Set(dates).size !== dates.length) return 'duplicate';
  const first = startOfWeek(today);
  const last = addDays(first, MANUAL_HIGH_DAYS_LAST_OFFSET);
  if (dates.some((x) => x < first || x > last)) return 'out_of_range';
  const perWeek = new Map<IsoDate, number>();
  for (const x of dates) perWeek.set(startOfWeek(x), (perWeek.get(startOfWeek(x)) ?? 0) + 1);
  return [...perWeek.values()].some((n) => n > ZIGZAG_MAX_HIGH_DAYS) ? 'too_many_in_week' : null;
}

/**
 * The plan to apply to the week of `date`. A zigzag with `highDaysFrom: 'scheduled'` becomes a weekdays zigzag over
 * that week's scheduled workout days (0 workouts -> linear); 'manual' does the same over the coach's chosen dates in
 * that week, falling back to the scheduled days when none is chosen. The low-day reduction is then balanced over the
 * week's real count, so the week still totals 7 x base. Every other plan is returned as is.
 */
export function resolveWeekPlan(plan: WeekPlan, date: IsoDate, trainingDays: ReadonlySet<IsoDate>): WeekPlan {
  if (plan.pattern !== 'zigzag' || (plan.highDaysFrom !== 'scheduled' && plan.highDaysFrom !== 'manual')) return plan;
  const chosen = plan.highDaysFrom === 'manual' ? manualHighWeekdays(plan.manualHighDates ?? [], date) : [];
  const highDays = chosen.length > 0 ? chosen : scheduledHighDays(trainingDays, date);
  if (highDays.length === 0) return { pattern: 'linear' };
  return { pattern: 'zigzag', highDays, extra: plan.extra, highDaysFrom: 'weekdays' };
}

/** The kind of a date (higher / lower / standard / training / rest) under a plan and the client's schedule. */
export function dayKindOf(plan: WeekPlan, date: IsoDate, trainingDays: ReadonlySet<IsoDate>): DayKind {
  const zero: NutritionGoal = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  return rawTarget(zero, resolveWeekPlan(plan, date, trainingDays), date, trainingDays.has(date)).kind;
}

/** Mon-Sun targets for the week containing `date`, with the week total against 7 x base. */
export function weekTargets(
  base: NutritionGoal,
  plan: WeekPlan,
  date: IsoDate,
  trainingDays: ReadonlySet<IsoDate>,
  floorKcal: number = DAY_FLOOR_KCAL,
): WeekTargets {
  const monday = startOfWeek(date);
  const resolved = resolveWeekPlan(plan, date, trainingDays);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(monday, i);
    return { date: d, ...dayTargets(base, resolved, d, trainingDays.has(d), floorKcal) };
  });
  const totalCalories = days.reduce((s, d) => s + d.calories, 0);
  const baseWeekCalories = base.calories * 7;
  return { days, totalCalories, baseWeekCalories, balanced: totalCalories === baseWeekCalories };
}

// ---- validation: the floor-error cases, with the ways to fix them as data ----

export type FixOption =
  /** Zigzag: add at most this many kcal on each higher day (scale the grams down to fit). */
  | { kind: 'reduce_extra'; maxExtraKcal: number }
  /** Zigzag: use at most this many higher days. */
  | { kind: 'fewer_high_days'; maxHighDays: number }
  /** Raise the base daily goal to at least this. */
  | { kind: 'raise_base'; minBaseKcal: number }
  /** Training / rest: cut at most this many kcal from the base on a day kind. */
  | { kind: 'reduce_cut'; maxCutKcal: number }
  /** Training / rest: an override target must be at least this. */
  | { kind: 'raise_override'; minKcal: number };

export type PlanIssueCode = 'bad_high_days' | 'bad_grams' | 'floor_week_total' | 'floor_day' | 'macro_below_zero' | 'bad_number';
export type PlanIssue = {
  code: PlanIssueCode;
  /** Day kind(s) that break the rule, when it is about a day. */
  kinds: DayKind[];
  /** The lowest kcal the plan gives (floor errors) or null. */
  lowestKcal: number | null;
  floorKcal: number;
  options: FixOption[];
  /** macro_below_zero: which macros go below 0 g (so the words can name them). */
  macros?: MacroGramKey[];
  /** bad_grams on a zigzag: every extra is 0, or one is outside 0 to 300 g. */
  gramsProblem?: 'all_zero' | 'out_of_range';
};
export type PlanWarningCode = 'higher_day_large' | 'under_min_kcal';
export type PlanWarning = { code: PlanWarningCode; kcal: number };
export type PlanValidation = { errors: PlanIssue[]; warnings: PlanWarning[] };

const issue = (code: PlanIssueCode, floorKcal: number, extra: Partial<Omit<PlanIssue, 'code' | 'floorKcal'>> = {}): PlanIssue => ({
  code,
  kinds: [],
  lowestKcal: null,
  floorKcal,
  options: [],
  ...extra,
});

const gramsOutOfBounds = (g: MacroGrams, min: number) => MACRO_GRAM_KEYS.some((k) => !Number.isFinite(g[k]) || g[k] < min || g[k] > WEEK_PLAN_MAX_GRAMS);

/** Lowest kcal a lower day gets when each of `n` higher days adds `extraKcal` (matches zigzagSplit's rounding). */
const lowestLowerKcal = (baseKcal: number, extraKcal: number, n: number) => baseKcal - Math.ceil((extraKcal * n) / (7 - n));

function validateZigzag(base: NutritionGoal, plan: ZigzagPlan, floorKcal: number, out: PlanValidation) {
  const high = normalizeHighDays(plan.highDays);
  if (high.length < 1 || high.length > ZIGZAG_MAX_HIGH_DAYS || high.length !== plan.highDays.length) {
    out.errors.push(issue('bad_high_days', floorKcal));
    // Out-of-range grams show beside the field even while the high-day count is wrong (frame 18b).
    if (gramsOutOfBounds(plan.extra, 0)) out.errors.push(issue('bad_grams', floorKcal, { gramsProblem: 'out_of_range' }));
    return;
  }
  const outOfRange = gramsOutOfBounds(plan.extra, 0);
  if (outOfRange || MACRO_GRAM_KEYS.every((k) => plan.extra[k] === 0)) {
    out.errors.push(issue('bad_grams', floorKcal, { gramsProblem: outOfRange ? 'out_of_range' : 'all_zero' }));
    return;
  }
  const n = high.length;
  const extraKcal = gramsKcal(plan.extra);
  const split = zigzagSplit(base, high, plan.extra);
  const lowDays = WEEKDAYS.filter((d) => !high.includes(d));
  const below = MACRO_GRAM_KEYS.filter((k) => lowDays.some((d) => split[d][k] < 0));
  if (below.length > 0) out.errors.push(issue('macro_below_zero', floorKcal, { kinds: ['lower'], macros: below }));
  const lowest = lowestLowerKcal(base.calories, extraKcal, n);
  if (lowest < floorKcal) {
    const options: FixOption[] = [];
    const room = base.calories - floorKcal;
    if (room > 0) options.push({ kind: 'reduce_extra', maxExtraKcal: Math.floor((room * (7 - n)) / n) });
    for (let m = n - 1; m >= 1; m--) {
      if (lowestLowerKcal(base.calories, extraKcal, m) >= floorKcal) {
        options.push({ kind: 'fewer_high_days', maxHighDays: m });
        break;
      }
    }
    options.push({ kind: 'raise_base', minBaseKcal: floorKcal + Math.ceil((extraKcal * n) / (7 - n)) });
    out.errors.push(issue('floor_week_total', floorKcal, { kinds: ['lower'], lowestKcal: lowest, options }));
  }
  if (extraKcal > base.calories * HIGHER_DAY_WARN_SHARE) out.warnings.push({ code: 'higher_day_large', kcal: base.calories + extraKcal });
}

/**
 * Scheduled mode: the number of higher days is the week's workout count (1..cap), so the floor and the no-negative-grams
 * checks run for every N and the worst case of each error is kept. The stored fallback list was checked already.
 */
function validateScheduledZigzag(base: NutritionGoal, plan: ZigzagPlan, floorKcal: number, out: PlanValidation) {
  if (out.errors.some((e) => e.code === 'bad_high_days' || e.code === 'bad_grams')) return;
  const worst = new Map<string, PlanIssue>();
  for (const e of out.errors) worst.set(`${e.code}:${e.kinds.join()}`, e);
  for (let n = 1; n <= ZIGZAG_MAX_HIGH_DAYS; n++) {
    const sub: PlanValidation = { errors: [], warnings: [] };
    validateZigzag(base, { ...plan, highDaysFrom: 'weekdays', highDays: WEEKDAYS.slice(0, n) }, floorKcal, sub);
    for (const e of sub.errors) {
      const key = `${e.code}:${e.kinds.join()}`;
      const old = worst.get(key);
      if (!old || (e.lowestKcal ?? Infinity) < (old.lowestKcal ?? Infinity)) worst.set(key, e);
    }
    for (const w of sub.warnings) if (!out.warnings.some((x) => x.code === w.code && x.kcal >= w.kcal)) out.warnings = [...out.warnings.filter((x) => x.code !== w.code), w];
  }
  out.errors = [...worst.values()];
}

function validateTrainingRest(base: NutritionGoal, plan: TrainingRestPlan, floorKcal: number, out: PlanValidation) {
  if (gramsOutOfBounds(plan.train, -WEEK_PLAN_MAX_GRAMS) || gramsOutOfBounds(plan.rest, -WEEK_PLAN_MAX_GRAMS)) {
    out.errors.push(issue('bad_grams', floorKcal));
    return;
  }
  const kinds: { kind: DayKind; goal: NutritionGoal; override: NutritionGoal | undefined }[] = [
    { kind: 'training', goal: addGrams(base, plan.train), override: plan.overrides?.training },
    { kind: 'rest', goal: addGrams(base, plan.rest), override: plan.overrides?.rest },
  ];
  const under: DayKind[] = [];
  const overrideUnder: DayKind[] = [];
  let lowest = Infinity;
  for (const { kind, goal, override } of kinds) {
    const g = override ?? goal;
    if (MACRO_GRAM_KEYS.some((k) => g[k] < 0)) out.errors.push(issue('macro_below_zero', floorKcal, { kinds: [kind] }));
    if (g.calories < floorKcal) (override ? overrideUnder : under).push(kind);
    lowest = Math.min(lowest, g.calories);
  }
  if (under.length > 0) {
    const lowestDelta = Math.min(...kinds.filter((k) => under.includes(k.kind)).map((k) => k.goal.calories - base.calories));
    const options: FixOption[] = [];
    if (base.calories >= floorKcal) options.push({ kind: 'reduce_cut', maxCutKcal: base.calories - floorKcal });
    options.push({ kind: 'raise_base', minBaseKcal: floorKcal - lowestDelta });
    out.errors.push(issue('floor_day', floorKcal, { kinds: under, lowestKcal: lowest, options }));
  }
  if (overrideUnder.length > 0) {
    out.errors.push(
      issue('floor_day', floorKcal, { kinds: overrideUnder, lowestKcal: lowest, options: [{ kind: 'raise_override', minKcal: floorKcal }] }),
    );
  }
}

/**
 * Checks a plan against a base goal. Errors block saving (they carry the fix options as data); warnings do not.
 * `warnKcal` (e.g. the calculator's MIN_KCAL for the client's sex) only adds a warning, like the N1 coach warning.
 */
export function validateWeekPlan(base: NutritionGoal, plan: WeekPlan, floorKcal: number = DAY_FLOOR_KCAL, warnKcal?: number): PlanValidation {
  const out: PlanValidation = { errors: [], warnings: [] };
  if (!weekPlanInputsOk(base, plan, floorKcal)) {
    out.errors.push(issue('bad_number', floorKcal));
    return out;
  }
  if (plan.pattern === 'linear') return out;
  if (base.calories < floorKcal) {
    out.errors.push(
      issue('floor_day', floorKcal, { kinds: ['standard'], lowestKcal: base.calories, options: [{ kind: 'raise_base', minBaseKcal: floorKcal }] }),
    );
    return out;
  }
  if (plan.pattern === 'zigzag') {
    validateZigzag(base, plan, floorKcal, out);
    if (plan.highDaysFrom === 'scheduled' || plan.highDaysFrom === 'manual') validateScheduledZigzag(base, plan, floorKcal, out);
  } else validateTrainingRest(base, plan, floorKcal, out);
  if (warnKcal !== undefined && out.errors.length === 0) {
    const lowest =
      plan.pattern === 'zigzag'
        ? lowestLowerKcal(
            base.calories,
            gramsKcal(plan.extra),
            plan.highDaysFrom === 'scheduled' || plan.highDaysFrom === 'manual' ? ZIGZAG_MAX_HIGH_DAYS : normalizeHighDays(plan.highDays).length,
          )
        : Math.min(
            plan.overrides?.training?.calories ?? base.calories + gramsKcal(plan.train),
            plan.overrides?.rest?.calories ?? base.calories + gramsKcal(plan.rest),
          );
    if (lowest < warnKcal) out.warnings.push({ code: 'under_min_kcal', kcal: lowest });
  }
  return out;
}
