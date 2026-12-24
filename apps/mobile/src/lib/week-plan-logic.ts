// N3: the client's copy of the coach's weekly plan, kept on the phone so the Food tab shows the day's target offline.
// Pure (unit tested). A missing or broken copy reads as "no plan", which is exactly the Food tab before N3.
import {
  cleanWording,
  clientFloorKcal,
  dayTargetView,
  formatPlainDayMonth,
  kcalByDay,
  selectFeedback,
  startOfWeek,
  weekView,
  type DayTargetView,
  type Feedback,
  type FeedbackWording,
  type GoalDirection,
  type IsoDate,
  type MacroTargets,
  type MealMacros,
  type TempGoal,
  type WeekPlanRecord,
  type WeekView,
} from '@caltracker/shared';
import type { FoodDay } from './food-logic';

/** The coach's switches for the client from a date on (nutrition_week_plans.hints_on / positive_on). */
export type FeedbackSwitch = { effectiveFrom: IsoDate; hintsOn: boolean; positiveOn: boolean };
/** N3 PR5: what the hint / praise cards need besides the plan. No switch row = the coach never set messages = no card. */
export type FeedbackState = {
  switches: FeedbackSwitch[];
  /** The goal direction of the client's latest sent calculation; null = unknown (only praise shows). */
  direction: GoalDirection | null;
  wording: FeedbackWording;
};
export const EMPTY_FEEDBACK: FeedbackState = { switches: [], direction: null, wording: {} };

export type PlanState = {
  /** Every saved plan of this client (newest wins per day); empty = Linear. */
  records: WeekPlanRecord[];
  /** Temporary calorie weeks (never two on one day); empty = only the normal goal. */
  temps: TempGoal[];
  /** The coach's own minimum (N1); the floor is max(1,200, this). */
  minCalories: number | null;
  /** Scheduled workout dates by week (key = the Monday). A week missing here is unknown. */
  trainingWeeks: Record<IsoDate, IsoDate[]>;
  feedback: FeedbackState;
};

export const EMPTY_PLAN_STATE: PlanState = { records: [], temps: [], minCalories: null, trainingWeeks: {}, feedback: EMPTY_FEEDBACK };
/** Weeks of workout dates kept (the Food tab pages back a few weeks). */
const KEEP_WEEKS = 8;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isGrams = (v: unknown) => isRec(v) && isNum(v.protein) && isNum(v.carbs) && isNum(v.fat);
const isGoal = (v: unknown) => isGrams(v) && isNum((v as Record<string, unknown>).calories);

function isRecord(v: unknown): v is WeekPlanRecord {
  if (!isRec(v) || typeof v.effectiveFrom !== 'string' || !ISO.test(v.effectiveFrom) || !isRec(v.plan)) return false;
  const p = v.plan;
  if (p.pattern === 'linear') return true;
  if (p.pattern === 'zigzag') {
    const from = p.highDaysFrom;
    const dates = p.manualHighDates;
    return (
      Array.isArray(p.highDays) &&
      p.highDays.every(isNum) &&
      isGrams(p.extra) &&
      (from === undefined || from === 'weekdays' || from === 'scheduled' || from === 'manual') &&
      (dates === undefined || (Array.isArray(dates) && dates.every((d) => typeof d === 'string' && ISO.test(d))))
    );
  }
  if (p.pattern === 'training_rest') {
    const o = p.overrides;
    return isGrams(p.train) && isGrams(p.rest) && (o === undefined || (isRec(o) && (o.training === undefined || isGoal(o.training)) && (o.rest === undefined || isGoal(o.rest))));
  }
  return false;
}

const isNumOrNull = (v: unknown) => v === null || isNum(v);
function isTempGoal(v: unknown): v is TempGoal {
  if (!isRec(v) || typeof v.startsOn !== 'string' || !ISO.test(v.startsOn) || typeof v.endsOn !== 'string' || !ISO.test(v.endsOn)) return false;
  const t = v.targets;
  return (
    (v.label === null || typeof v.label === 'string') &&
    isRec(t) && isNum(t.calories) && isNumOrNull(t.protein) && isNumOrNull(t.carbs) && isNumOrNull(t.fat) &&
    isRecord({ effectiveFrom: v.startsOn, plan: v.plan })
  );
}

/** The saved copy's stretches; anything unreadable is left out. */
export const parseTempGoals = (v: unknown): TempGoal[] => (Array.isArray(v) ? v.filter(isTempGoal) : []);

const DIRECTIONS: readonly string[] = ['lose', 'maintain', 'gain'];
function parseFeedback(v: unknown): FeedbackState {
  if (!isRec(v)) return EMPTY_FEEDBACK;
  const switches = Array.isArray(v.switches)
    ? v.switches.flatMap((x): FeedbackSwitch[] =>
        isRec(x) && typeof x.effectiveFrom === 'string' && ISO.test(x.effectiveFrom) && typeof x.hintsOn === 'boolean' && typeof x.positiveOn === 'boolean'
          ? [{ effectiveFrom: x.effectiveFrom, hintsOn: x.hintsOn, positiveOn: x.positiveOn }]
          : [],
      )
    : [];
  return {
    switches,
    direction: typeof v.direction === 'string' && DIRECTIONS.includes(v.direction) ? (v.direction as GoalDirection) : null,
    wording: cleanWording(v.wording),
  };
}

export function parsePlanCache(raw: string | null): PlanState {
  if (raw === null) return EMPTY_PLAN_STATE;
  try {
    const v: unknown = JSON.parse(raw);
    if (!isRec(v)) return EMPTY_PLAN_STATE;
    const trainingWeeks: Record<IsoDate, IsoDate[]> = {};
    if (isRec(v.trainingWeeks)) {
      for (const [k, list] of Object.entries(v.trainingWeeks)) {
        if (ISO.test(k) && Array.isArray(list)) trainingWeeks[k] = list.filter((d): d is string => typeof d === 'string' && ISO.test(d));
      }
    }
    return {
      records: Array.isArray(v.records) ? v.records.filter(isRecord) : [],
      temps: parseTempGoals(v.temps),
      minCalories: isNum(v.minCalories) ? v.minCalories : null,
      trainingWeeks,
      feedback: parseFeedback(v.feedback),
    };
  } catch {
    return EMPTY_PLAN_STATE;
  }
}

/** The state with one week's scheduled workout dates, keeping the newest KEEP_WEEKS weeks. */
export function withTrainingWeek(s: PlanState, monday: IsoDate, dates: readonly IsoDate[]): PlanState {
  const weeks = { ...s.trainingWeeks, [monday]: [...dates] };
  const keep = Object.keys(weeks).sort().slice(-KEEP_WEEKS);
  return { ...s, trainingWeeks: Object.fromEntries(keep.map((k) => [k, weeks[k]])) };
}

/** Scheduled workout dates of the week holding `day`, or null while that week is unknown. */
export function trainingSetFor(s: PlanState, day: IsoDate): Set<IsoDate> | null {
  const list = s.trainingWeeks[startOfWeek(day)];
  return list ? new Set(list) : null;
}

/** True when any saved plan or stretch is Training / rest or a zigzag that follows workouts (E8): only then are workout dates needed. */
export const needsCalendar = (s: PlanState): boolean =>
  [...s.records, ...s.temps].some(({ plan: p }) => p.pattern === 'training_rest' || (p.pattern === 'zigzag' && (p.highDaysFrom === 'scheduled' || p.highDaysFrom === 'manual')));

/**
 * The state after reading the plans and the temporary weeks. A failed read of either (null) keeps its saved copy.
 */
export function withPlanRead(s: PlanState, got: Pick<PlanState, 'records' | 'minCalories'> | null, temps: TempGoal[] | null): PlanState {
  return { ...s, ...(got ? { records: got.records, minCalories: got.minCalories } : {}), temps: temps ?? s.temps };
}

/** The Food tab's offline mark: the day's meals or its temporary weeks could not be read, so what shows may be old. */
export const foodOffline = (status: FoodDay['status'], tempsFailed: boolean): boolean => status === 'offline' || status === 'failed' || tempsFailed;

/** Who set the goal on the card. On a stretch day the number is the coach's stretch, so "Changed by you" would be false. */
export const goalSourceOn = <T>(view: DayTargetView, source: T | null): T | null => (view.stretch ? null : source);

type Meal = { id: string; eatenOn: IsoDate; macros: MealMacros };

/** A day's targets for the Food tab and Today: the base targets unchanged while no plan applies (or none is known). */
export function foodDayTarget(targets: MacroTargets | null, plan: PlanState, day: IsoDate): DayTargetView {
  return dayTargetView(targets, plan.records, day, trainingSetFor(plan, day), clientFloorKcal(plan.minCalories), plan.temps);
}

/**
 * The Food tab's Week view: the kept history plus the shown meals (server + queued, so a meal logged offline counts at
 * once), each meal once. Null when no plan applies to that week.
 */
export function foodWeekOf(a: {
  targets: MacroTargets | null;
  plan: PlanState;
  history: readonly Meal[];
  shown: readonly Meal[];
  day: IsoDate;
  today: IsoDate;
  knownFrom: IsoDate;
}): WeekView | null {
  if (a.plan.records.length === 0 && a.plan.temps.length === 0) return null;
  const byId = new Map<string, Meal>(a.history.map((m) => [m.id, m]));
  for (const m of a.shown) byId.set(m.id, m);
  return weekView({
    base: a.targets,
    records: a.plan.records,
    day: a.day,
    today: a.today,
    trainingDays: trainingSetFor(a.plan, a.day),
    kcalByDay: kcalByDay([...byId.values()]),
    knownFrom: a.knownFrom,
    floor: clientFloorKcal(a.plan.minCalories),
    temps: a.plan.temps,
  });
}

/**
 * The hint / praise card for a day or the week so far, or null. Only once the coach has saved messages for the client
 * (no row = nothing changes for them). Without a known goal only praise shows (it needs no direction). `settingsDay` picks
 * the switches in effect then, so a past week keeps the settings it had.
 */
export function feedbackFor(plan: PlanState, scope: 'day' | 'week', days: ReadonlyArray<{ eaten: number | null; target: number | null }>, settingsDay: IsoDate): Feedback | null {
  const f = plan.feedback;
  const on = f.switches.filter((x) => x.effectiveFrom <= settingsDay).sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0];
  if (!on) return null;
  const card = selectFeedback(scope, days, f.direction ?? 'maintain', { positiveOn: on.positiveOn, hintsOn: on.hintsOn, wording: f.wording });
  return card && f.direction === null && card.kind !== 'praise' ? null : card;
}

/** The week card from the week view: past days only (today is still being logged), "Not logged" days never count. */
export function weekFeedbackOf(plan: PlanState, week: WeekView): Feedback | null {
  const past = week.rows.filter((r) => r.status === 'on_track' || r.status === 'below_floor' || r.status === 'logged' || r.status === 'not_logged');
  // The switches in effect on the newest day shown (today for this week), so a plan saved today already counts.
  const asOf = [...week.rows].reverse().find((r) => r.status !== 'upcoming')?.date ?? week.monday;
  return feedbackFor(plan, 'week', past.map((r) => ({ eaten: r.eaten, target: r.target })), asOf);
}

/** The week card second line: the plan pattern and when the current plan began ("Zigzag plan · since Mon 14 Dec"). */
export function weekPlanSubtitle(patternLabel: string, fromLabel: string | null): string {
  return fromLabel ? `${patternLabel} plan · since ${fromLabel}` : `${patternLabel} plan`;
}

/** The tag on the Food target card on a stretch day: "Holiday · until 6 Jan", or "Until 6 Jan" without a label. */
export function stretchTag(stretch: DayTargetView['stretch']): string | null {
  if (!stretch) return null;
  const until = `ntil ${formatPlainDayMonth(stretch.endsOn)}`;
  return stretch.label ? `${stretch.label} · u${until}` : `U${until}`;
}
