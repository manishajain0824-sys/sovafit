import {
  DAY_FLOOR_KCAL,
  WEEK_PLAN_MAX_GRAMS,
  ZIGZAG_MAX_HIGH_DAYS,
  gramsKcal,
  groupNumber,
  manualHighDatesIssue,
  addDays,
  normalizeHighDays,
  weekTargets,
  type DayKind,
  type DayMacros,
  type SetDayResult,
  type FixOption,
  type HighDaysFrom,
  type ManualHighDatesIssue,
  type IsoDate,
  type MacroGrams,
  type NutritionGoal,
  type PlanIssue,
  type WeekDayTarget,
  type WeekPattern,
  type WeekPlan,
} from '@caltracker/shared';

// N3 coach web: the weekly plan editor's pure logic. A draft (what the coach typed) becomes a WeekPlan for the
// shared validateWeekPlan / weekTargets and for save_nutrition_week_plan; floor errors become fix choices as data.

export type Macro = 'protein' | 'carbs' | 'fat';
export const MACROS: readonly Macro[] = ['protein', 'carbs', 'fat'];
export const MACRO_LABEL: Record<Macro, string> = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
export type MacroText = Record<Macro, string>;

/** A saved plan row, as the editor and the history list read it. */
export type WeekPlanRow = {
  id: string;
  effectiveFrom: IsoDate;
  pattern: WeekPattern;
  highDays: number[] | null;
  /** Zigzag: which days are higher: fixed weekdays, the client's scheduled workouts, or dates the coach picked. */
  highDaysFrom: HighDaysFrom;
  manualHighDates: IsoDate[];
  extra: MacroGrams | null;
  train: MacroGrams | null;
  rest: MacroGrams | null;
  /** Whole-target overrides for a training / rest day, when the coach set one. */
  trainingTarget: NutritionGoal | null;
  restTarget: NutritionGoal | null;
  /** Per-day targets the coach set (Monday first), or null when the pattern decides the days. */
  dayOverrides: DayMacros[] | null;
  hintsOn: boolean;
  positiveOn: boolean;
  note: string;
  createdAt: string;
  byName: string;
};

export type Draft = {
  pattern: WeekPattern;
  highDays: number[];
  highDaysFrom: HighDaysFrom;
  manualHighDates: IsoDate[];
  /** Zigzag: grams added on each higher day. */
  extra: MacroText;
  /** Training / rest: the whole macro target of each day kind. */
  training: MacroText;
  rest: MacroText;
  /** The coach typed a day: seven targets (Monday first) that replace the pattern's numbers. Null = the pattern decides. */
  days: DayMacros[] | null;
  note: string;
  hintsOn: boolean;
  positiveOn: boolean;
};

/** The lowest kcal any day may have: 1,200, or the coach's own higher minimum for this client. */
export const floorFor = (minCalories: number | null): number => Math.max(DAY_FLOOR_KCAL, minCalories ?? 0);

const text = (n: number): string => String(Math.round(n * 10) / 10);
const macroText = (g: { protein: number; carbs: number; fat: number }): MacroText => ({ protein: text(g.protein), carbs: text(g.carbs), fat: text(g.fat) });
const plus = (b: NutritionGoal, d: MacroGrams): MacroText => macroText({ protein: b.protein + d.protein, carbs: b.carbs + d.carbs, fat: b.fat + d.fat });
/** A training / rest day's kcal as the plan stores it: the base goal's kcal plus the kcal of the grams changed against the base. */
export const dayKcal = (base: NutritionGoal, g: { protein: number; carbs: number; fat: number }) =>
  Math.round(base.calories + 4 * (g.protein - base.protein) + 4 * (g.carbs - base.carbs) + 9 * (g.fat - base.fat));

export function newDraft(base: NutritionGoal): Draft {
  return {
    pattern: 'zigzag',
    highDays: [6, 7],
    highDaysFrom: 'weekdays',
    manualHighDates: [],
    extra: { protein: '0', carbs: '60', fat: '10' },
    training: plus(base, { protein: 0, carbs: 40, fat: 0 }),
    rest: plus(base, { protein: 0, carbs: -Math.min(40, Math.round(base.carbs)), fat: 0 }),
    days: null,
    note: '',
    hintsOn: false,
    positiveOn: true,
  };
}

export function planFromRow(r: WeekPlanRow): WeekPlan {
  if (r.pattern === 'zigzag' && r.highDays && r.extra) {
    if (r.highDaysFrom === 'weekdays') return { pattern: 'zigzag', highDays: r.highDays, extra: r.extra };
    return { pattern: 'zigzag', highDays: r.highDays, extra: r.extra, highDaysFrom: r.highDaysFrom, ...(r.highDaysFrom === 'manual' ? { manualHighDates: r.manualHighDates } : {}) };
  }
  if (r.pattern === 'training_rest' && r.train && r.rest) {
    const overrides = { ...(r.trainingTarget ? { training: r.trainingTarget } : {}), ...(r.restTarget ? { rest: r.restTarget } : {}) };
    return { pattern: 'training_rest', train: r.train, rest: r.rest, ...(Object.keys(overrides).length ? { overrides } : {}) };
  }
  return { pattern: 'linear' };
}

export function draftFromRow(r: WeekPlanRow, base: NutritionGoal): Draft {
  const d = { ...newDraft(base), note: r.note, hintsOn: r.hintsOn, positiveOn: r.positiveOn, pattern: r.pattern };
  // A saved per-day plan opens on the Zigzag tab: the higher days are the days above the daily goal (at most 3, the highest).
  if (r.dayOverrides) {
    const high = r.dayOverrides.flatMap((x, i) => (x.calories > base.calories ? [{ n: i + 1, k: x.calories }] : []));
    const top = high.sort((a, b) => b.k - a.k).slice(0, ZIGZAG_MAX_HIGH_DAYS).map((h) => h.n);
    return { ...d, pattern: 'zigzag', highDays: normalizeHighDays(top.length ? top : [6, 7]), days: r.dayOverrides.map((x) => ({ ...x })) };
  }
  if (r.pattern === 'zigzag' && r.highDays && r.extra) return { ...d, highDays: [...r.highDays], highDaysFrom: r.highDaysFrom, manualHighDates: [...r.manualHighDates], extra: macroText(r.extra) };
  if (r.pattern === 'training_rest' && r.train && r.rest) {
    return { ...d, training: r.trainingTarget ? macroText(r.trainingTarget) : plus(base, r.train), rest: r.restTarget ? macroText(r.restTarget) : plus(base, r.rest) };
  }
  return d;
}

export type DraftErrors = Partial<Record<'highDays' | 'manualDates' | 'extra' | 'protein' | 'carbs' | 'fat' | 'training_protein' | 'training_carbs' | 'training_fat' | 'rest_protein' | 'rest_carbs' | 'rest_fat', string>>;
export type PlanParse = { ok: true; plan: WeekPlan } | { ok: false; errors: DraftErrors };

/** A typed number: blank or letters = null; at most one decimal; never negative. */
export function parseGrams(s: string): number | null {
  const t = s.trim().replace(/^\+/, '');
  if (!/^\d{1,4}(\.\d)?$/.test(t)) return null;
  return Number(t);
}

const round1 = (n: number) => Math.round(n * 10) / 10;

const MANUAL_ISSUE_LINE: Record<ManualHighDatesIssue, string> = {
  duplicate: 'A day is picked twice.',
  out_of_range: 'Pick days from this week up to 8 weeks ahead.',
  too_many_in_week: 'Pick at most 3 higher days in a week.',
};
/** The coach-facing line for a shared manual-dates check. */
export const manualIssueLine = (i: ManualHighDatesIssue): string => MANUAL_ISSUE_LINE[i];

/** `today` (the client's today) bounds the manual dates; the check itself is the shared `manualHighDatesIssue`. */
export function draftToPlan(d: Draft, base: NutritionGoal, today?: IsoDate): PlanParse {
  if (d.pattern === 'linear') return { ok: true, plan: { pattern: 'linear' } };
  const errors: DraftErrors = {};
  if (d.pattern === 'zigzag') {
    const high = normalizeHighDays(d.highDays);
    const from = d.highDaysFrom;
    if (from === 'weekdays' && (high.length < 1 || high.length > ZIGZAG_MAX_HIGH_DAYS)) errors.highDays = 'Choose 1 to 3 higher days.';
    const manual = [...d.manualHighDates].sort();
    if (from === 'manual' && today) {
      const issue = manualHighDatesIssue(manual, today);
      if (issue) errors.manualDates = manualIssueLine(issue);
    }
    const extra = {} as MacroGrams;
    for (const m of MACROS) {
      const v = parseGrams(d.extra[m]);
      if (v === null || v > WEEK_PLAN_MAX_GRAMS) errors[m] = `${MACRO_LABEL[m]} extra can be 0 to ${WEEK_PLAN_MAX_GRAMS} g.`;
      else extra[m] = v;
    }
    if (!errors.protein && !errors.carbs && !errors.fat && MACROS.every((m) => extra[m] === 0)) errors.extra = 'Add some extra to at least one macro.';
    if (Object.keys(errors).length) return { ok: false, errors };
    if (from === 'weekdays') return { ok: true, plan: { pattern: 'zigzag', highDays: high, extra } };
    // highDays stays stored as the fallback for old phone builds.
    const fallback = high.length >= 1 && high.length <= ZIGZAG_MAX_HIGH_DAYS ? high : [6, 7];
    return { ok: true, plan: { pattern: 'zigzag', highDays: fallback, extra, highDaysFrom: from, ...(from === 'manual' ? { manualHighDates: manual } : {}) } };
  }
  const deltas = {} as Record<'training' | 'rest', MacroGrams>;
  for (const kind of ['training', 'rest'] as const) {
    const delta = {} as MacroGrams;
    for (const m of MACROS) {
      const v = parseGrams(d[kind][m]);
      const lo = Math.max(0, round1(base[m] - WEEK_PLAN_MAX_GRAMS));
      const hi = round1(base[m] + WEEK_PLAN_MAX_GRAMS);
      if (v === null || v < lo || v > hi) errors[`${kind}_${m}`] = `${MACRO_LABEL[m]} can be ${groupNumber(lo)} to ${groupNumber(hi)} g (within ${WEEK_PLAN_MAX_GRAMS} g of the daily goal).`;
      else {
        delta[m] = round1(v - base[m]);
      }
    }
    deltas[kind] = delta;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, plan: { pattern: 'training_rest', train: deltas.training, rest: deltas.rest } };
}

export type Preview = {
  days: WeekDayTarget[];
  total: number;
  baseWeek: number;
  /** Indexes (0 = Mon) of days under the floor. Shown with their real numbers, never lifted. */
  belowFloor: number[];
};

/** The week from `monday` for a plan. The shared fn is called with no floor so a day under it keeps its real number. */
export function previewOf(base: NutritionGoal, plan: WeekPlan, monday: IsoDate, trainingDays: ReadonlySet<IsoDate>, floor: number): Preview {
  const w = weekTargets(base, plan, monday, trainingDays, 0);
  return {
    days: w.days,
    total: w.totalCalories,
    baseWeek: w.baseWeekCalories,
    belowFloor: w.days.flatMap((d, i) => (d.calories < floor ? [i] : [])),
  };
}

const KIND_NAME: Partial<Record<DayKind, string>> = { lower: 'Lower days', higher: 'Higher days', training: 'Training day', rest: 'Rest day', standard: 'The daily goal' };
const kcal = (n: number | null) => (n === null ? '' : `${groupNumber(Math.round(n))} kcal`);

/** Roving-tabindex arrow keys for a radio group: the index to move to, or null when the key is not an arrow/Home/End. */
export function nextRadioIndex(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/** The week view loads workouts from this Monday for two weeks; a picked week from the third on has no preview. */
export const PREVIEW_WEEKS = 2;
export function weekHasNoPreview(pickMonday: IsoDate, thisMonday: IsoDate): boolean {
  return pickMonday >= addDays(thisMonday, 7 * PREVIEW_WEEKS);
}

/** One plain line per floor error (the mockup's inline messages). Never raw database text. */
export function planIssueLines(errors: readonly PlanIssue[]): string[] {
  return errors.map((e) => {
    const floor = `${kcal(e.floorKcal)} floor`;
    const who = e.kinds[0] ?? 'standard';
    switch (e.code) {
      case 'floor_week_total':
        return `Lower days would be ${kcal(e.lowestKcal)}, below the ${floor}. Lower the extras or raise the weekly average.`;
      case 'floor_day':
        return `${KIND_NAME[who]} is ${kcal(e.lowestKcal)}, below the ${floor}.`;
      case 'macro_below_zero':
        return `${KIND_NAME[who] ?? 'A day'} would go below 0 g of a macro. Lower the extras or the cut.`;
      case 'bad_high_days':
        return 'Choose 1 to 3 higher days.';
      case 'bad_grams':
        return `Each macro must be within ${WEEK_PLAN_MAX_GRAMS} g.`;
      default:
        return 'Check the numbers.';
    }
  });
}

export type FixId = 'reduce_extra' | 'fewer_high_days' | 'raise_base' | 'to_training_rest' | 'raise_override';
export type FixChoice = {
  id: FixId;
  title: string;
  effect: string;
  /** What the week looks like after: "Lower days 1,208". Empty when it needs another screen. */
  result: string;
  recommended: boolean;
  option?: FixOption;
};

function lowestKcal(base: NutritionGoal, draft: Draft): number | null {
  const p = draftToPlan(draft, base);
  if (!p.ok) return null;
  const w = weekTargets(base, p.plan, '2026-01-05', new Set(), 0);
  return Math.min(...w.days.map((d) => d.calories));
}

/** Scale the extras down (whole grams) so one higher day adds at most `maxKcal`. */
function scaledExtra(extra: MacroText, maxKcal: number): MacroText {
  const g = { protein: Number(extra.protein) || 0, carbs: Number(extra.carbs) || 0, fat: Number(extra.fat) || 0 };
  const total = gramsKcal(g);
  if (total <= maxKcal || total === 0) return extra;
  const f = Math.max(0, maxKcal) / total;
  return { protein: String(Math.floor(g.protein * f)), carbs: String(Math.floor(g.carbs * f)), fat: String(Math.floor(g.fat * f)) };
}

/** The ways to clear the floor errors, with the result of each. The first applicable `reduce_extra` / `raise_override` is recommended. */
export function fixChoices(draft: Draft, base: NutritionGoal, errors: readonly PlanIssue[]): FixChoice[] {
  const out: FixChoice[] = [];
  for (const e of errors) {
    for (const o of e.options) {
      if (o.kind === 'reduce_extra') {
        const next = { ...draft, extra: scaledExtra(draft.extra, o.maxExtraKcal) };
        const low = lowestKcal(base, next);
        out.push({
          id: 'reduce_extra',
          title: 'Reduce extras',
          effect: `Add at most ${kcal(o.maxExtraKcal)} on each higher day`,
          result: low === null ? '' : `Lower days ${groupNumber(low)}`,
          recommended: true,
          option: o,
        });
      } else if (o.kind === 'fewer_high_days') {
        const next = { ...draft, highDays: normalizeHighDays(draft.highDays).slice(0, o.maxHighDays) };
        const low = lowestKcal(base, next);
        out.push({
          id: 'fewer_high_days',
          title: o.maxHighDays === 1 ? 'Use one higher day' : `Use ${o.maxHighDays} higher days`,
          effect: `Keep ${o.maxHighDays} of your ${draft.highDays.length} higher days`,
          result: low === null ? '' : `Lower days ${groupNumber(low)}`,
          recommended: false,
          option: o,
        });
      } else if (o.kind === 'raise_base') {
        out.push({
          id: 'raise_base',
          title: 'Raise the daily goal',
          effect: `Minimum that clears it: ${kcal(o.minBaseKcal)} a day (opens the calculator)`,
          result: '',
          recommended: false,
          option: o,
        });
      } else if (o.kind === 'reduce_cut') {
        // Training / rest days are grams against the base goal: lift each day under the floor with carbs.
        const floorKcal = base.calories - o.maxCutKcal;
        out.push({
          id: 'raise_override',
          title: `Raise to ${kcal(floorKcal)}`,
          effect: `Add carbs to each day under ${kcal(floorKcal)}`,
          result: `All days at least ${groupNumber(floorKcal)}`,
          recommended: true,
          option: o,
        });
      }
    }
  }
  if (draft.pattern === 'zigzag' && out.length > 0) {
    out.push({ id: 'to_training_rest', title: 'Switch to Training / rest', effect: "Targets follow the client's workout calendar", result: '', recommended: false });
  }
  // Only one recommended: the first.
  let seen = false;
  return out.map((c) => {
    const rec = c.recommended && !seen;
    if (rec) seen = true;
    return { ...c, recommended: rec };
  });
}

/** Applies one fix to a draft; `changes` is the "What changed" chips. Fixes that need another screen return the draft unchanged. */
export function applyFix(draft: Draft, choice: FixChoice, base: NutritionGoal): { draft: Draft; changes: string[] } {
  const o = choice.option;
  if (choice.id === 'reduce_extra' && o?.kind === 'reduce_extra') {
    const extra = scaledExtra(draft.extra, o.maxExtraKcal);
    const changes = MACROS.filter((m) => extra[m] !== draft.extra[m]).map((m) => `${MACRO_LABEL[m]} +${draft.extra[m]} → +${extra[m]} g`);
    return { draft: { ...draft, extra }, changes };
  }
  if (choice.id === 'fewer_high_days' && o?.kind === 'fewer_high_days') {
    const high = normalizeHighDays(draft.highDays).slice(0, o.maxHighDays);
    return { draft: { ...draft, highDays: high }, changes: [`Higher days ${draft.highDays.length} → ${high.length}`] };
  }
  if (choice.id === 'to_training_rest') {
    return { draft: { ...draft, pattern: 'training_rest' }, changes: ['Pattern → Training / rest'] };
  }
  if (choice.id === 'raise_override' && o?.kind === 'reduce_cut') {
    const minKcal = base.calories - o.maxCutKcal;
    const next = { ...draft, training: { ...draft.training }, rest: { ...draft.rest } };
    const changes: string[] = [];
    for (const kind of ['training', 'rest'] as const) {
      const g = { protein: Number(next[kind].protein) || 0, carbs: Number(next[kind].carbs) || 0, fat: Number(next[kind].fat) || 0 };
      const short = minKcal - dayKcal(base, g);
      if (short > 0) {
        const carbs = g.carbs + Math.ceil(short / 4);
        next[kind].carbs = String(carbs);
        changes.push(`${kind === 'training' ? 'Training' : 'Rest'} day carbs ${g.carbs} → ${carbs} g`);
      }
    }
    return { draft: next, changes };
  }
  return { draft, changes: [] };
}

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** One line for the plan history: "Zigzag: Sat, Sun higher, +60 g carbs, +10 g fat". */
export function planSummary(r: WeekPlanRow, base: NutritionGoal | null): string {
  if (r.pattern === 'zigzag' && r.highDays && r.extra) {
    const extra = MACROS.filter((m) => r.extra![m] > 0).map((m) => `+${r.extra![m]} g ${m}`);
    if (r.highDaysFrom === 'scheduled') return `Zigzag: higher on scheduled workout days, ${extra.join(', ')}`;
    if (r.highDaysFrom === 'manual') return `Zigzag: higher on chosen days (${r.manualHighDates.length}), other weeks on scheduled workout days, ${extra.join(', ')}`;
    return `Zigzag: ${normalizeHighDays(r.highDays).map((d) => WEEKDAY_SHORT[d - 1]).join(', ')} higher, ${extra.join(', ')}`;
  }
  if (r.pattern === 'training_rest') {
    const kcalOf = (target: NutritionGoal | null, d: MacroGrams | null) => {
      if (target) return `${groupNumber(target.calories)} kcal`;
      if (!d || !base) return null;
      return `${groupNumber(dayKcal(base, { protein: base.protein + d.protein, carbs: base.carbs + d.carbs, fat: base.fat + d.fat }))} kcal`;
    };
    const t = kcalOf(r.trainingTarget, r.train);
    const rest = kcalOf(r.restTarget, r.rest);
    return t && rest ? `Training / rest: training ${t}, rest ${rest}` : 'Training / rest';
  }
  return 'Linear: the same every day';
}

/** The saved `day_overrides` json ({"1": {calories, protein, carbs, fat}, ... "7"}) as seven days, Monday first. Null when absent or not whole. */
export function parseDayOverrides(json: unknown): DayMacros[] | null {
  if (typeof json !== 'object' || json === null) return null;
  const o = json as Record<string, unknown>;
  const out: DayMacros[] = [];
  for (let d = 1; d <= 7; d++) {
    const e = o[String(d)] as Record<string, unknown> | undefined;
    if (!e || typeof e !== 'object') return null;
    const [calories, protein, carbs, fat] = [e.calories, e.protein, e.carbs, e.fat].map(Number);
    if (![calories, protein, carbs, fat].every((n) => Number.isFinite(n))) return null;
    out.push({ calories: calories!, protein: protein!, carbs: carbs!, fat: fat! });
  }
  return out;
}

/** The seven days as the `p_days` json of save_nutrition_week_plan_days. */
export function daysPayload(days: readonly DayMacros[]): Record<string, DayMacros> {
  return Object.fromEntries(days.map((d, i) => [String(i + 1), { calories: Math.round(d.calories), protein: d.protein, carbs: d.carbs, fat: d.fat }]));
}

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const dayName = (index: number): string => DAY_NAMES[index] ?? '';

/** ISO weekdays (1 = Monday) as "Mon–Thu" for a run of 3 or more, else "Mon, Wed and Thu". */
export function dayListText(isoDays: readonly number[]): string {
  const days = [...isoDays].sort((a, b) => a - b);
  const names = days.map((d) => WEEKDAY_SHORT[d - 1] ?? '');
  const last = names[names.length - 1] ?? '';
  const run = days.length >= 3 && days.every((d, i) => i === 0 || d === (days[i - 1] ?? 0) + 1);
  if (run) return `${names[0]}\u2013${last}`;
  if (names.length <= 1) return last;
  return `${names.slice(0, -1).join(', ')} and ${last}`;
}

/** The plain line for a day edit the shared setDayTarget refused (the day sheet, mockup W2b). `index` is the day being typed. */
export function dayEditBlockedLine(r: Extract<SetDayResult, { ok: false }>, index: number): string {
  const floor = groupNumber(r.floor);
  if (r.code === 'day_below_floor') return `${dayName(index)} can't go under ${floor}. Raise ${dayName(index)} or lower the daily target.`;
  return `That leaves ${dayListText(r.days)} under ${floor}. Lower ${dayName(index)} or raise the daily target.`;
}

/** Each macro's share of the day's calories, whole percent, adding to 100 (largest remainder). */
export function macroPercents(g: { protein: number; carbs: number; fat: number }): { protein: number; carbs: number; fat: number } {
  const k = [4 * g.protein, 4 * g.carbs, 9 * g.fat];
  const total = k[0]! + k[1]! + k[2]!;
  if (total <= 0) return { protein: 0, carbs: 0, fat: 0 };
  const raw = k.map((x) => (100 * x) / total);
  const out = raw.map((x) => Math.floor(x));
  let left = 100 - out.reduce((a, b) => a + b, 0);
  raw
    .map((x, i) => ({ i, r: x - Math.floor(x) }))
    .sort((a, b) => b.r - a.r)
    .forEach(({ i }) => {
      if (left > 0) {
        out[i]! += 1;
        left -= 1;
      }
    });
  return { protein: out[0]!, carbs: out[1]!, fat: out[2]! };
}
