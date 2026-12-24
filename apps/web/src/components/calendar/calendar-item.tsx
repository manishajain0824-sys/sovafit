import { formatLogDuration, type AddedWorkoutLine, type AddedWorkoutState, type IsoDate, type PlannedSwapNote, type WorkoutPreview } from '@caltracker/shared';
import { cx } from '@/components/ui/cx';
import type { LiveLogRef } from '@/lib/workout-link';
import styles from './calendar.module.css';

export type CalendarItem = {
  id: string;
  name: string;
  programName: string | null;
  /**
   * The finished log of this planned workout: a string once done, null when none is finished, absent when the
   * calendar doesn't track logging. Matched by the planned workout, never by the log's finish date.
   */
  logId?: string | null;
  /** A workout the client added and finished themselves (no planned workout): a link to its log, never moved. */
  addedByClient?: boolean;
  /** With addedByClient: it was started from the client's Any time list (a workout shared without a day): labelled "Any time". */
  anyTime?: boolean;
  /** With anyTime: "4 exercises · 24 min" (doneSummary). */
  doneSummary?: string;
  /**
   * A workout the client added to a coming day and hasn't started (with addedByClient, never counted as planned): what
   * can be done with it, and its exercises to read. `id` is then the added workout's own, never a planned workout's.
   */
  added?: { state: AddedWorkoutState; lines: readonly AddedWorkoutLine[] };
  /**
   * A client-added workout done instead of a planned one (Swap today's workout; its name is then the swap line). The
   * note ("Lower Body A was planned") or '' when there is none.
   */
  swapNote?: string;
  /** A planned workout the client swapped for another (it stays on its day): "Swapped", never Missed. */
  swapped?: boolean;
  /**
   * A swap the client chose but hasn't done yet (planned_swaps): the chosen workout's name. Shown as a "Swapped · not
   * done yet" chip and "Client swapped to B" (pendingSwapNote), never Missed. Absent when done or swapped by a completed
   * log (those win).
   */
  swappedFor?: string;
  /** Its first exercises, shown on the selected day's workouts. */
  preview?: WorkoutPreview;
  /** Its finished log was logged by the coach (an in-person session), not by the client. */
  loggedByCoach?: boolean;
  /**
   * Its finished log swapped, added or removed exercises compared with the plan: the one-line summary ("Push-up
   * instead of Dumbbell Bench Press · +1 exercise", planChangesLine), shown as a "Changed" tag. Absent when it didn't.
   */
  changes?: string;
  /** Has an unfinished log. Today (or later) it shows "In progress"; a past day stays Missed (the existing rule). */
  inProgress?: boolean;
  /** That unfinished log, for opening it (workoutLink). */
  liveLog?: LiveLogRef;
  /** From a program assignment: whether its program has Live Sync on, and this copy was edited or started. */
  liveSync?: { programLive: boolean; customised: boolean; started: boolean };
};

/**
 * A swap the client chose but hasn't done: a status chip where Missed would be ("Swapped · not done yet" on the info
 * tint, "Swapped · not done" on the warning tint once its day has passed; never the error red: it isn't Missed), then
 * "Client swapped to B". The words carry the meaning; screen readers hear both as one sentence.
 */
export function PendingSwapStatus({ note, chipClassName, lineClassName }: { note: PlannedSwapNote; chipClassName?: string | undefined; lineClassName: string | undefined }) {
  return (
    <>
      <span aria-hidden="true" className={cx(styles.swapPendingNote, note.past && styles.swapPendingPast, chipClassName)}>
        {note.chip}
      </span>
      <span aria-hidden="true" className={lineClassName}>
        {note.line}
      </span>
      <span className={styles.srOnly}>{note.spoken}</span>
    </>
  );
}

/** "3 exercises · Barbell Squat, Pushups, Pullups": a card's one-line summary (the names, never every set). */
export function previewSummary(preview: WorkoutPreview): string {
  const count = preview.lines.length + preview.more;
  const names = preview.lines.map((l) => l.text.replace(/^\d+× /, '').split(' · ')[0]);
  return `${count} ${count === 1 ? 'exercise' : 'exercises'} · ${names.join(', ')}${preview.more > 0 ? ', …' : ''}`;
}

/** "4 exercises · 24 min": what a finished session was, without its exercises' names. */
export function doneSummary(exercises: number | undefined, durationS: number | undefined): string {
  return [exercises ? `${exercises} ${exercises === 1 ? 'exercise' : 'exercises'}` : '', durationS !== undefined ? formatLogDuration(durationS) : ''].filter(Boolean).join(' · ');
}

/** DOM id of a workout's name button, so focus can return to it after a change. */
export const calendarItemDomId = (itemId: string) => `calendar-item-${itemId}`;
export function focusCalendarItem(itemId: string): void {
  document.getElementById(calendarItemDomId(itemId))?.focus();
}
/** DOM id of the selected day's "+", so focus has somewhere to go after a workout is deleted. */
export const calendarAddDomId = (date: IsoDate) => `calendar-add-${date}`;
