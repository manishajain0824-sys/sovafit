import type { IsoDate } from '../dates/dates';

/**
 * What the words about a client's workouts mean, once, for Home and Sova (the coach's assistant). Sova's reads send the
 * finished word, so the AI never decides what one means. Dates are the coach's own calendar days.
 */

/** A client with no finished workout for this many days has gone quiet (the design spec's "no workout in 5+ days"). */
export const QUIET_DAYS = 5;

export type PlannedWorkoutState = {
  scheduledOn: IsoDate;
  /** Finished it, or finished a swap in its place. */
  done: boolean;
  /** Not done, and no swap chosen for it. A swap chosen but not finished is neither done nor left undone. */
  leftUndone: boolean;
};

/** Missed: left undone, its day is over, and the client had already joined (before that they couldn't see it). */
export function isMissed(w: Omit<PlannedWorkoutState, 'done'>, today: IsoDate, joinedOn: IsoDate): boolean {
  return w.leftUndone && w.scheduledOn < today && w.scheduledOn >= joinedOn;
}

/** The one word for a planned workout. `planned` is everything neither done nor missed, a swap not finished included. */
export function workoutWord(w: PlannedWorkoutState, today: IsoDate, joinedOn: IsoDate): 'done' | 'missed' | 'planned' {
  return w.done ? 'done' : isMissed(w, today, joinedOn) ? 'missed' : 'planned';
}
