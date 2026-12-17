// Energy loop E2: the rules behind the coach alerts (extra workout on a lower day, a swapped or moved workout, a
// missed higher day). Pure, no I/O: the database triggers in E3/E6 mirror these rules and the shared fixtures.
// "Date" always means the client's own calendar day (the caller converts instants with `localDateOf`).

import type { IsoDate } from '../dates/dates';
import { dayKindOf, trainingDaySet, type WeekPlan } from './week-plan';

/**
 * True when a finished workout is an unplanned extra on a lower day: the plan is a zigzag with a lower day on `date`,
 * the client has no workout scheduled that day, and the log finished that day. Linear, training / rest and a
 * scheduled-mode week with no workouts have no lower day, so they never alert (open question 9: no).
 */
export function isExtraWorkoutDay(
  date: IsoDate,
  scheduledDates: readonly IsoDate[],
  plan: WeekPlan,
  log: { completedOn: IsoDate },
): boolean {
  if (log.completedOn !== date) return false;
  const scheduled = trainingDaySet(scheduledDates);
  if (scheduled.has(date)) return false;
  return plan.pattern === 'zigzag' && dayKindOf(plan, date, scheduled) === 'lower';
}

export type DaySwapEvent = {
  workoutId: string;
  from: IsoDate;
  to: IsoDate;
  /** The other workout that took this one's day (a true swap), or null for a plain move. */
  swappedWith: string | null;
};
type ScheduledWorkout = { id: string; scheduledOn: IsoDate };

/**
 * Workouts present both before and after whose day changed, in the order of `after`. New and removed workouts are not
 * swap events. Two workouts exchanging days point at each other in `swappedWith`.
 */
export function daySwapEvents(before: readonly ScheduledWorkout[], after: readonly ScheduledWorkout[]): DaySwapEvent[] {
  const was = new Map(before.map((w) => [w.id, w.scheduledOn]));
  const moved = after
    .filter((w) => was.has(w.id) && was.get(w.id) !== w.scheduledOn)
    .map((w) => ({ workoutId: w.id, from: was.get(w.id) as IsoDate, to: w.scheduledOn }));
  return moved.map((m) => {
    const partner = moved.find((o) => o.workoutId !== m.workoutId && o.from === m.to && o.to === m.from);
    return { ...m, swappedWith: partner?.workoutId ?? null };
  });
}

/**
 * True when `date` was a scheduled higher day that is over (before `today`) and has no completed workout. Only a
 * zigzag plan has higher days; in scheduled mode the plan is resolved over `scheduledDates` first.
 */
export function missedHighDay(
  date: IsoDate,
  scheduledDates: readonly IsoDate[],
  completedDates: readonly IsoDate[],
  plan: WeekPlan,
  today: IsoDate,
): boolean {
  if (date >= today) return false;
  const scheduled = trainingDaySet(scheduledDates);
  if (!scheduled.has(date) || completedDates.includes(date)) return false;
  return plan.pattern === 'zigzag' && dayKindOf(plan, date, scheduled) === 'higher';
}
