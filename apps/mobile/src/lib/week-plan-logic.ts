// N3: the client's copy of the coach's weekly plan, kept on the phone so the Food tab shows the day's target offline.
// Pure (unit tested). A missing or broken copy reads as "no plan", which is exactly the Food tab before N3.
import {
  clientFloorKcal,
  dayTargetView,
  kcalByDay,
  startOfWeek,
  weekView,
  type DayTargetView,
  type IsoDate,
  type MacroTargets,
  type MealMacros,
  type WeekPlanRecord,
  type WeekView,
} from '@caltracker/shared';

export type PlanState = {
  /** Every saved plan of this client (newest wins per day); empty = Linear. */
  records: WeekPlanRecord[];
  /** The coach's own minimum (N1); the floor is max(1,200, this). */
  minCalories: number | null;
  /** Scheduled workout dates by week (key = the Monday). A week missing here is unknown. */
  trainingWeeks: Record<IsoDate, IsoDate[]>;
};

export const EMPTY_PLAN_STATE: PlanState = { records: [], minCalories: null, trainingWeeks: {} };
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
  if (p.pattern === 'zigzag') return Array.isArray(p.highDays) && p.highDays.every(isNum) && isGrams(p.extra);
  if (p.pattern === 'training_rest') {
    const o = p.overrides;
    return isGrams(p.train) && isGrams(p.rest) && (o === undefined || (isRec(o) && (o.training === undefined || isGoal(o.training)) && (o.rest === undefined || isGoal(o.rest))));
  }
  return false;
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
      minCalories: isNum(v.minCalories) ? v.minCalories : null,
      trainingWeeks,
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

/** True when any saved plan is Training / rest (only then are workout dates needed). */
export const needsCalendar = (s: PlanState): boolean => s.records.some((r) => r.plan.pattern === 'training_rest');

type Meal = { id: string; eatenOn: IsoDate; macros: MealMacros };

/** A day's targets for the Food tab and Today: the base targets unchanged while no plan applies (or none is known). */
export function foodDayTarget(targets: MacroTargets | null, plan: PlanState, day: IsoDate): DayTargetView {
  return dayTargetView(targets, plan.records, day, trainingSetFor(plan, day), clientFloorKcal(plan.minCalories));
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
  if (a.plan.records.length === 0) return null;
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
  });
}
