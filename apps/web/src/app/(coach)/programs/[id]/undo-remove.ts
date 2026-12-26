import type { RemovedSlot } from '../actions';
import type { Slot } from './program-grid';

/** How long the bar offers Undo after a workout is removed from a program. */
export const UNDO_SECONDS = 5;

export const removedMessage = (name: string, week: number, day: number) => `${name} removed from Week ${week}, Day ${day}`;

/**
 * The slot back in its old week, day and place. If another workout now sits in that place, it and the ones after it
 * move down one (the same rule as addProgramWorkout), so the slot goes before them; a free place moves nothing. The
 * same list comes back if the slot is already in it.
 */
export function restoreSlot(slots: Slot[], slot: Slot): Slot[] {
  if (slots.some((s) => s.id === slot.id)) return slots;
  const inCell = (s: Slot) => s.week === slot.week && s.day === slot.day;
  const taken = slots.some((s) => inCell(s) && s.position === slot.position);
  const shifted = taken ? slots.map((s) => (inCell(s) && s.position >= slot.position ? { ...s, position: s.position + 1 } : s)) : slots;
  return [...shifted, slot];
}

/** What Undo says when putting the workout back fails. */
export const undoFailedMessage = (name: string) => `Couldn't put ${name} back. Add it again from the Library.`;

/**
 * The slot to put back: the row the database actually deleted, not the page's copy (another window may have moved it).
 * Null when nothing was deleted (it was already gone). If the workout's name couldn't be read, the page's name is used
 * when it is the same workout; a different workout without a name gives null too.
 */
export function slotToRestore(page: Slot, removed: RemovedSlot | null): Slot | null {
  if (!removed) return null;
  const workoutName = removed.workoutName || (removed.workoutId === page.workoutId ? page.workoutName : '');
  if (!workoutName) return null;
  return { id: page.id, week: removed.week, day: removed.day, position: removed.position, workoutId: removed.workoutId, workoutName };
}
