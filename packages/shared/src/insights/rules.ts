// Insight rules for the coach (A1/I1 plan section 1, owner decisions 15 Dec 2026). Pure: the nightly job feeds in
// the rows it read and stores only the conclusion. Every result says whether the data was enough; "not enough"
// never triggers. Intake, weight and effort results are for the coach only (see RULE_AUDIENCE in wording.ts).

import { addDays, diffDays, isoWeekday, type IsoDate } from '../dates/dates';
import { dayTargets, type DayKind, type WeekPlan } from '../food/week-plan';
import type { NutritionGoal } from '../nutrition/macro-calculator';
import { mean, median, type Sufficiency } from './stats';

export type { Sufficiency } from './stats';

// ---- I1-1 same-weekday misses ----

export type ScheduledDay = { date: IsoDate; done: boolean };
export type MissedWeekdayOptions = { misses?: number; window?: number; otherDaysMinRate?: number };
export type MissedWeekdayResult = {
  triggered: boolean;
  sufficiency: Sufficiency;
  weekday: number | null;
  /** The dates of the last `window` scheduled workouts on that weekday, oldest first. */
  dates: IsoDate[];
  missed: number;
  otherDaysRate: number | null;
};

/** 4 of the last 5 scheduled <weekday> workouts missed and the other days at least 70% done. Only scheduled days count. */
export function missedWeekday(days: readonly ScheduledDay[], opts: MissedWeekdayOptions = {}): MissedWeekdayResult {
  const { misses = 4, window = 5, otherDaysMinRate = 0.7 } = opts;
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  let best: MissedWeekdayResult | null = null;
  let anyFull = false;
  for (let wd = 1; wd <= 7; wd++) {
    const mine = sorted.filter((d) => isoWeekday(d.date) === wd);
    if (mine.length < window) continue;
    anyFull = true;
    const last = mine.slice(-window);
    const missed = last.filter((d) => !d.done).length;
    if (missed < misses) continue;
    const others = sorted.filter((d) => isoWeekday(d.date) !== wd);
    if (others.length < 3) continue;
    const rate = others.filter((d) => d.done).length / others.length;
    if (rate < otherDaysMinRate) continue;
    if (!best || missed > best.missed) {
      best = { triggered: true, sufficiency: 'enough', weekday: wd, dates: last.map((d) => d.date), missed, otherDaysRate: rate };
    }
  }
  return best ?? { triggered: false, sufficiency: anyFull ? 'enough' : 'not_enough', weekday: null, dates: [], missed: 0, otherDaysRate: null };
}

// ---- I1-2 comparable sessions and feel ----

export type Session = {
  date: IsoDate;
  /** Total volume in kg of this run of the planned workout. */
  volumeKg: number;
  /** 1..5 (feelScore), null when the client did not answer. */
  feel: number | null;
  deload?: boolean;
};

export const COMPARABLE_VOLUME_SHARE = 0.05;
export const MIN_USUAL_RUNS = 3;

/** Same planned workout, neither is a deload, and the volume is within 5% of the earlier one. */
export function comparableSessions(prev: Session, cur: Session): boolean {
  if (prev.deload || cur.deload) return false;
  if (!(prev.volumeKg > 0) || !(cur.volumeKg > 0)) return false;
  return Math.abs(cur.volumeKg - prev.volumeKg) / prev.volumeKg <= COMPARABLE_VOLUME_SHARE;
}

export type HarderResult = {
  triggered: boolean;
  sufficiency: Sufficiency;
  medianFeel: number | null;
  /** The comparable sessions that felt harder, oldest first. */
  sessions: Session[];
};

/**
 * `history` = every run of ONE planned workout, any order. Triggers when the last `count` runs are comparable to
 * each other and each felt at least `steps` above the client's median feel for that workout in the runs before
 * them. Needs 3 earlier answered runs so the median means something.
 */
export function harderAtSameLoad(history: readonly Session[], opts: { steps?: number; count?: number } = {}): HarderResult {
  const { steps = 2, count = 2 } = opts;
  const sorted = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const last = sorted.slice(-count);
  // Decision (manager, 15 Dec 2026): the median is over the runs BEFORE the ones being judged. Including them would let
  // a hard streak raise its own bar (e.g. 2,2,2,3,4,5 has median 2.5, so a 4 would no longer count as 2 steps up).
  const earlier = sorted.slice(0, -count).filter((s) => s.feel !== null);
  const med = median(earlier.map((s) => s.feel as number));
  if (earlier.length < MIN_USUAL_RUNS || last.length < count) return { triggered: false, sufficiency: 'not_enough', medianFeel: med, sessions: [] };
  const comparable = last.every((s, i) => i === 0 || comparableSessions(last[i - 1] as Session, s));
  const harder = last.every((s) => s.feel !== null && s.feel >= (med as number) + steps);
  const triggered = comparable && harder;
  return { triggered, sufficiency: 'enough', medianFeel: med, sessions: triggered ? last : [] };
}

// ---- I1-3 weekly baseline ----

export type WeekLoad = { weekStart: IsoDate; volumeKg: number; sessions: number };
export type BaselineResult = {
  below: boolean;
  sufficiency: Sufficiency;
  baselineVolumeKg: number | null;
  baselineSessions: number | null;
  /** Share of the baseline reached, by whichever of volume and sessions is lower. */
  share: number | null;
};

/** `current` against the mean of the (up to 4) `previous` weeks; needs 3 previous weeks with training in them. */
export function weeklyBaseline(current: WeekLoad, previous: readonly WeekLoad[], maxShare = 0.8): BaselineResult {
  const base = previous.slice(-4).filter((w) => w.sessions > 0);
  if (base.length < 3) return { below: false, sufficiency: 'not_enough', baselineVolumeKg: null, baselineSessions: null, share: null };
  const v = mean(base.map((w) => w.volumeKg)) as number;
  const s = mean(base.map((w) => w.sessions)) as number;
  const share = Math.min(v > 0 ? current.volumeKg / v : 1, current.sessions / s);
  return { below: share <= maxShare, sufficiency: base.length === 4 ? 'enough' : 'limited', baselineVolumeKg: v, baselineSessions: s, share };
}

// ---- adherence against the N3 day targets ----

export type Eaten = { date: IsoDate; kcal: number | null; proteinG: number | null };
export type DayAgainst = { date: IsoDate; kind: DayKind; targetKcal: number; targetProteinG: number; kcal: number | null; proteinG: number | null };

/** Each date's N3 target (reusing dayTargets) next to what was logged. A day with nothing logged keeps null, never 0. */
export function adherenceDays(
  base: NutritionGoal,
  plan: WeekPlan,
  eaten: readonly Eaten[],
  trainingDays: ReadonlySet<IsoDate>,
): DayAgainst[] {
  return eaten.map((e) => {
    const t = dayTargets(base, plan, e.date, trainingDays.has(e.date));
    return { date: e.date, kind: t.kind, targetKcal: t.calories, targetProteinG: t.protein, kcal: e.kcal, proteinG: e.proteinG };
  });
}

export type LowIntakeResult = { low: boolean; sufficiency: Sufficiency; loggedDays: number; share: number | null };

/** Average logged kcal against the same days' targets; needs `minLoggedDays` logged days. */
export function intakeVsTarget(days: readonly DayAgainst[], maxShare = 0.85, minLoggedDays = 4): LowIntakeResult {
  const logged = days.filter((d) => d.kcal !== null);
  if (logged.length < minLoggedDays) return { low: false, sufficiency: 'not_enough', loggedDays: logged.length, share: null };
  const eaten = logged.reduce((s, d) => s + (d.kcal as number), 0);
  const target = logged.reduce((s, d) => s + d.targetKcal, 0);
  const share = target > 0 ? eaten / target : null;
  return { low: share !== null && share < maxShare, sufficiency: 'enough', loggedDays: logged.length, share };
}

export type ProteinResult = { triggered: boolean; sufficiency: Sufficiency; loggedDays: number; underDays: number };

/** I1-4: protein under 80% of the day's target on at least 4 of the last 7 logged days (and at least 4 logged). */
export function proteinUnderTarget(days: readonly DayAgainst[], opts: { share?: number; underDays?: number } = {}): ProteinResult {
  const { share = 0.8, underDays: need = 4 } = opts;
  const logged = days
    .filter((d) => d.proteinG !== null && d.targetProteinG > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-7);
  const under = logged.filter((d) => (d.proteinG as number) < d.targetProteinG * share).length;
  if (logged.length < 4) return { triggered: false, sufficiency: 'not_enough', loggedDays: logged.length, underDays: under };
  return { triggered: under >= need, sufficiency: 'enough', loggedDays: logged.length, underDays: under };
}

/** I1-3: lower output and lower logged intake in the same week. Coach only. */
export function lowerOutputLowerIntake(baseline: BaselineResult, intake: LowIntakeResult): { triggered: boolean; sufficiency: Sufficiency } {
  if (baseline.sufficiency === 'not_enough' || intake.sufficiency === 'not_enough') return { triggered: false, sufficiency: 'not_enough' };
  return { triggered: baseline.below && intake.low, sufficiency: baseline.sufficiency === 'limited' ? 'limited' : 'enough' };
}

// ---- I1-5 logging gap ----

export type LoggingGapResult = { triggered: boolean; sufficiency: Sufficiency; lastWeekDays: number; earlierWeekDays: number[] };

/**
 * `loggedDates` = days with any food logged; `today` = the last day of the window. Triggers on at most 2 of the last 7
 * days logged after at least 5 of 7 in EACH of the 3 weeks before. Needs 28 days of history (`firstDate`).
 */
export function loggingGap(loggedDates: readonly IsoDate[], today: IsoDate, firstDate: IsoDate): LoggingGapResult {
  const set = new Set(loggedDates);
  const countWeek = (endOffset: number) => {
    let n = 0;
    for (let i = 0; i < 7; i++) if (set.has(addDays(today, -(endOffset + i)))) n++;
    return n;
  };
  const lastWeekDays = countWeek(0);
  const earlierWeekDays = [countWeek(7), countWeek(14), countWeek(21)];
  if (diffDays(firstDate, today) < 27) return { triggered: false, sufficiency: 'not_enough', lastWeekDays, earlierWeekDays };
  return { triggered: lastWeekDays <= 2 && earlierWeekDays.every((n) => n >= 5), sufficiency: 'enough', lastWeekDays, earlierWeekDays };
}

// ---- I1-6 weight vs plan ----

export type WeighIn = { date: IsoDate; kg: number };
export type WeightTrendResult = {
  triggered: boolean;
  sufficiency: Sufficiency;
  weighIns: number;
  /** kg per week moved toward the goal (negative = away), from the 7-day average at each end of the 21 days. */
  actualKgPerWeek: number | null;
};

/**
 * Lose / gain with a planned rate (kg a week, positive). Triggers when the 7-day average moved less than 25% of the
 * planned rate over the 21 days ending `today`. Needs 6 weigh-ins in 21 days, 70% of those days with food logged, and
 * at least one weigh-in in each end week; otherwise it is "not enough data", never a guess.
 */
export function weightTrend(
  weighIns: readonly WeighIn[],
  loggedDates: readonly IsoDate[],
  today: IsoDate,
  goal: { direction: 'lose' | 'gain'; plannedKgPerWeek: number },
  opts: { share?: number; minWeighIns?: number; minLoggedShare?: number } = {},
): WeightTrendResult {
  const { share = 0.25, minWeighIns = 6, minLoggedShare = 0.7 } = opts;
  const start = addDays(today, -20);
  const win = weighIns.filter((w) => w.date >= start && w.date <= today);
  const logged = new Set(loggedDates.filter((d) => d >= start && d <= today)).size;
  const first = win.filter((w) => w.date <= addDays(start, 6)).map((w) => w.kg);
  const last = win.filter((w) => w.date >= addDays(today, -6)).map((w) => w.kg);
  if (win.length < minWeighIns || logged / 21 < minLoggedShare || first.length === 0 || last.length === 0 || !(goal.plannedKgPerWeek > 0)) {
    return { triggered: false, sufficiency: 'not_enough', weighIns: win.length, actualKgPerWeek: null };
  }
  // The two end weeks are 14 days apart (their middles), so two weeks of movement.
  const change = ((mean(last) as number) - (mean(first) as number)) / 2;
  const toward = goal.direction === 'lose' ? -change : change;
  return { triggered: toward < goal.plannedKgPerWeek * share, sufficiency: 'enough', weighIns: win.length, actualKgPerWeek: toward };
}

// ---- I1-7 sleep shift ----

export type SleepNight = { date: IsoDate; hours: number };
export type SleepShiftResult = { triggered: boolean; sufficiency: Sufficiency; recentAvg: number | null; baselineAvg: number | null };

/**
 * 7-day average sleep at least `drop` hours below the client's own 28 days before it, AND sessions felt harder
 * (`harderFeel`: I1-2 fired, or the average feel went up). Needs 5 nights in the last 7 and 14 in the 28 before.
 */
export function sleepShift(nights: readonly SleepNight[], today: IsoDate, harderFeel: boolean, drop = 1): SleepShiftResult {
  const recent = nights.filter((n) => n.date > addDays(today, -7) && n.date <= today).map((n) => n.hours);
  const base = nights.filter((n) => n.date > addDays(today, -35) && n.date <= addDays(today, -7)).map((n) => n.hours);
  if (recent.length < 5 || base.length < 14) return { triggered: false, sufficiency: 'not_enough', recentAvg: null, baselineAvg: null };
  const r = mean(recent) as number;
  const b = mean(base) as number;
  return { triggered: harderFeel && b - r >= drop, sufficiency: 'enough', recentAvg: r, baselineAvg: b };
}

/** Average feel this week above the client's own earlier average (for sleepShift's harderFeel). */
export function feelWentUp(thisWeek: readonly number[], earlier: readonly number[], minSteps = 0.5): boolean {
  const a = mean(thisWeek);
  const b = mean(earlier);
  return a !== null && b !== null && a - b >= minSteps;
}

// ---- hard sessions and the Training / rest pattern ----

/** `changesDayTarget` is always false: a hard workout never moves the day target (owner 15 Dec 2026). */
export type PatternSuggestion = { suggest: boolean; changesDayTarget: false };

/**
 * A suggestion for the COACH only: a Linear client with at least 3 Hard / Max sessions in each of the last 2 weeks
 * could try the Training / rest pattern. It never changes a day's target by itself.
 */
export function trainingRestSuggestion(
  pattern: WeekPlan['pattern'],
  hardSessionsPerWeek: readonly number[],
  minPerWeek = 3,
  weeks = 2,
): PatternSuggestion {
  const recent = hardSessionsPerWeek.slice(-weeks);
  return { suggest: pattern === 'linear' && recent.length === weeks && recent.every((n) => n >= minPerWeek), changesDayTarget: false };
}
