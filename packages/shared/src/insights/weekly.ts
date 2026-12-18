// I1-10 weekly check-in draft (A1/I1 plan, owner decision 15 Dec 2026: made Sunday 18:00 coach time, never sent without
// the coach pressing Send). Pure: the insights-run Edge Function feeds in one client's week and stores the result as a
// draft. The summary is for the coach only; the message is client text (neutral, editable by the coach before sending).

import { addDays, type IsoDate } from '../dates/dates';
import { mean } from './stats';
import { CLIENT_TEXT, fillText } from './wording';
import type { WeighIn } from './rules';

export type DraftDay = {
  date: IsoDate;
  /** Logged kcal / protein; null = nothing logged (never 0). */
  kcal: number | null;
  proteinG: number | null;
  /** The day's target (N3 dayTargets), null when the client has none. */
  targetKcal: number | null;
  targetProteinG: number | null;
};

export type WeeklyDraftInput = {
  /** Monday of the week. */
  weekStart: IsoDate;
  /** Workouts scheduled in the week and whether each was completed. */
  scheduled: ReadonlyArray<{ date: IsoDate; done: boolean }>;
  /** Completed logs finished in the week (scheduled or not). */
  completedSessions: number;
  /** Feel answers (1..5) of the week's completed logs. */
  feels: readonly number[];
  prs: number;
  /** The 7 days of the week (missing days count as not logged). */
  days: readonly DraftDay[];
  /** Weigh-ins from the 14 days before the week through its end. */
  weighIns: readonly WeighIn[];
  sleepHours: readonly number[];
  openInsights: number;
};

export type WeeklySummary = {
  weekStart: IsoDate;
  weekEnd: IsoDate;
  sessionsDone: number;
  sessionsPlanned: number;
  plannedDone: number;
  prs: number;
  avgFeel: number | null;
  daysLogged: number;
  avgKcal: number | null;
  avgKcalTarget: number | null;
  avgProteinG: number | null;
  avgProteinTarget: number | null;
  /** Last weigh-in of the week minus the last one before it; null without both. */
  weightChangeKg: number | null;
  weighIns: number;
  avgSleepHours: number | null;
  openInsights: number;
};

const round = (x: number | null, dp: number) => (x === null ? null : Math.round(x * 10 ** dp) / 10 ** dp);

/** The week's numbers for the coach. Averages are over logged days only, against those same days' targets. */
export function weeklySummary(i: WeeklyDraftInput): WeeklySummary {
  const weekEnd = addDays(i.weekStart, 6);
  const inWeek = (d: IsoDate) => d >= i.weekStart && d <= weekEnd;
  const days = i.days.filter((d) => inWeek(d.date));
  const logged = days.filter((d) => d.kcal !== null);
  const withTarget = logged.filter((d) => d.targetKcal !== null);
  const protein = days.filter((d) => d.proteinG !== null);
  const proteinTarget = protein.filter((d) => d.targetProteinG !== null);
  const sorted = [...i.weighIns].sort((a, b) => a.date.localeCompare(b.date));
  const during = sorted.filter((w) => inWeek(w.date));
  const before = sorted.filter((w) => w.date < i.weekStart && w.date >= addDays(i.weekStart, -14));
  const lastDuring = during.at(-1);
  const lastBefore = before.at(-1);
  const scheduled = i.scheduled.filter((s) => inWeek(s.date));
  return {
    weekStart: i.weekStart,
    weekEnd,
    sessionsDone: i.completedSessions,
    sessionsPlanned: scheduled.length,
    plannedDone: scheduled.filter((s) => s.done).length,
    prs: i.prs,
    avgFeel: round(mean(i.feels), 1),
    daysLogged: logged.length,
    avgKcal: round(mean(logged.map((d) => d.kcal as number)), 0),
    avgKcalTarget: round(mean(withTarget.map((d) => d.targetKcal as number)), 0),
    avgProteinG: round(mean(protein.map((d) => d.proteinG as number)), 0),
    avgProteinTarget: round(mean(proteinTarget.map((d) => d.targetProteinG as number)), 0),
    weightChangeKg: lastDuring && lastBefore ? round(lastDuring.kg - lastBefore.kg, 1) : null,
    weighIns: during.length,
    avgSleepHours: round(mean(i.sleepHours), 1),
    openInsights: i.openInsights,
  };
}

/**
 * The editable message the coach starts from. Client text: only sessions completed, never weight, intake, effort or
 * missed counts (CLIENT_TEXT rules). Nothing completed: an open question instead of a number.
 */
export function weeklyDraftMessage(firstName: string, s: WeeklySummary): string {
  const name = firstName.trim() || 'there';
  const t = s.sessionsDone > 0 ? CLIENT_TEXT.weekly_draft : CLIENT_TEXT.weekly_draft_quiet;
  return fillText(t.body, { name, done: s.sessionsDone, sessions: s.sessionsDone === 1 ? 'session' : 'sessions' });
}
