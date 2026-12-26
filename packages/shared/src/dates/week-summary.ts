import { addDays, startOfWeek } from './dates';
import type { IsoDate } from './dates';

/** A workout on a client's calendar, as its marks say it. */
export type WorkoutState = 'done' | 'missed' | 'in progress' | 'planned';
/** A calendar day's one mark. */
export type CalendarDayState = WorkoutState | 'none';

/**
 * The mark for a day from its workouts: in progress if one is being logged now, done once all are, missed if any was,
 * else planned. None without workouts.
 */
export function calendarDayState(states: readonly WorkoutState[]): CalendarDayState {
  if (states.length === 0) return 'none';
  if (states.includes('in progress')) return 'in progress';
  if (states.every((s) => s === 'done')) return 'done';
  return states.includes('missed') ? 'missed' : 'planned';
}

export type WeekWorkoutCounts = {
  /** The week counted, Monday to Sunday. */
  start: IsoDate;
  end: IsoDate;
  total: number;
  done: number;
  missed: number;
  /** Neither done nor missed yet, one being logged now included: done + missed + planned is the total. */
  planned: number;
  /** Done of the total, a whole number; 0 with no workouts. */
  percent: number;
};

/** The calendar's Week summary: the workouts of the Monday-to-Sunday week that `day` is in. */
export function weekWorkoutCounts(workouts: readonly { date: IsoDate; state: WorkoutState }[], day: IsoDate): WeekWorkoutCounts {
  const start = startOfWeek(day);
  const end = addDays(start, 6);
  const inWeek = workouts.filter((w) => w.date >= start && w.date <= end);
  const total = inWeek.length;
  const done = inWeek.filter((w) => w.state === 'done').length;
  const missed = inWeek.filter((w) => w.state === 'missed').length;
  return { start, end, total, done, missed, planned: total - done - missed, percent: total === 0 ? 0 : Math.round((done * 100) / total) };
}
