import type { IsoDate } from './dates';

/** A planned workout on a client's calendar: its day, and whether it was done (has a completed log). */
export type DatedWorkout = {
  id: string;
  date: IsoDate;
  done: boolean;
  /** When a done one was finished (ISO timestamp), if known: of two done on one day, the later is the last. */
  finishedAt?: string | null | undefined;
};

/** Whether `w` beats `best` as the last workout, both on the same day. */
function laterOnSameDay(w: DatedWorkout, best: DatedWorkout): boolean {
  if (w.done !== best.done) return w.done;
  if (w.done && w.finishedAt && best.finishedAt) return Date.parse(w.finishedAt) >= Date.parse(best.finishedAt);
  return true;
}

/**
 * The compact client calendar's two cards, by the same rules as the calendar itself (`today` is the viewer's own
 * today, as the calendar uses):
 * - last: the most recent workout before today, done or missed (an undone past one is Missed on the calendar), or
 *   one done today. On the same day a done one wins; of two done, the one finished later; else the later in the list.
 * - next: the first workout from today on that isn't done yet (today's included). On the same day, the first in
 *   the list (the calendar's order).
 * A done workout on a later day (logged ahead of its day) is neither.
 */
export function lastAndNextWorkout<T extends DatedWorkout>(workouts: readonly T[], today: IsoDate): { last: T | null; next: T | null } {
  let last: T | null = null;
  let next: T | null = null;
  for (const w of workouts) {
    if (w.date < today || (w.date === today && w.done)) {
      if (!last || w.date > last.date || (w.date === last.date && laterOnSameDay(w, last))) last = w;
    } else if (!w.done && w.date >= today) {
      if (!next || w.date < next.date) next = w;
    }
  }
  return { last, next };
}
