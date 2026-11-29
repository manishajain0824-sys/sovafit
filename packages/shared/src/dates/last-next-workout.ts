import type { IsoDate } from './dates';

/** A planned workout on a client's calendar: its day, and whether it was done (has a completed log). */
export type DatedWorkout = { id: string; date: IsoDate; done: boolean };

/**
 * The compact client calendar's two cards, by the same rules as the calendar itself (`today` is the viewer's own
 * today, as the calendar uses):
 * - last: the most recent workout before today, done or missed (an undone past one is Missed on the calendar), or
 *   one done today. On the same day a done one wins, else the later in the list.
 * - next: the first workout from today on that isn't done yet (today's included). On the same day, the first in
 *   the list (the calendar's order).
 * A done workout on a later day (logged ahead of its day) is neither.
 */
export function lastAndNextWorkout<T extends DatedWorkout>(workouts: readonly T[], today: IsoDate): { last: T | null; next: T | null } {
  let last: T | null = null;
  let next: T | null = null;
  for (const w of workouts) {
    if (w.date < today || (w.date === today && w.done)) {
      if (!last || w.date > last.date || (w.date === last.date && (w.done || !last.done))) last = w;
    } else if (!w.done && w.date >= today) {
      if (!next || w.date < next.date) next = w;
    }
  }
  return { last, next };
}
