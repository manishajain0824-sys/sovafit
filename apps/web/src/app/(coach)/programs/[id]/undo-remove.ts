import type { Slot } from './program-grid';

/** How long the bar offers Undo after a workout is removed from a program. */
export const UNDO_SECONDS = 5;

export const removedMessage = (name: string, week: number, day: number) => `${name} removed from Week ${week}, Day ${day}`;

/**
 * The slot back in its old week, day and place: workouts now at or after its position on that day move down one, so it
 * sits before anything added there since. The same list comes back if the slot is already in it.
 */
export function restoreSlot(slots: Slot[], slot: Slot): Slot[] {
  if (slots.some((s) => s.id === slot.id)) return slots;
  const shifted = slots.map((s) =>
    s.week === slot.week && s.day === slot.day && s.position >= slot.position ? { ...s, position: s.position + 1 } : s,
  );
  return [...shifted, slot];
}
