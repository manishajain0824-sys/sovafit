// Food notes (screen 4) wording and button state, kept out of the screen so they are unit-tested.
import { EMPTY_FOOD_NOTES, type FoodNotes } from '@caltracker/shared';

export type FoodNotesCopy = { intro: string; footnote: string; send: string; sent: string; clear: string; clearTitle: string; clearBody: string; cleared: string };

/** The coach by first name ("Coach Maya"), or "your coach". The intro's "she" is mockup v17's wording (MJ, 20 Dec). */
export function foodNotesCopy(coachName: string | null): FoodNotesCopy {
  const who = coachName ? `Coach ${coachName}` : 'your coach';
  const Who = coachName ? who : 'Your coach';
  return {
    intro: coachName ? `Tell ${who} once. Every plan she builds for you starts from this. About 30 seconds.` : 'Tell your coach once. Every plan they build for you starts from this. About 30 seconds.',
    clear: 'Clear my food notes',
    clearTitle: 'Clear your food notes?',
    clearBody: `${Who} will no longer see them. This can’t be undone.`,
    cleared: 'Food notes cleared',
    footnote: `Only you and ${who} see this. If you have an allergy, always check the ingredients yourself.`,
    send: `Send to ${who}`,
    sent: coachName ? `Sent to ${who}` : `Sent. ${Who} will see it.`,
  };
}

/** What the screen opens with: the saved answers, or nothing picked; the time choice defaults to 30 min (mockup). */
export function startingFoodNotes(saved: FoodNotes | null): FoodNotes {
  const base = saved ?? EMPTY_FOOD_NOTES;
  return { ...base, weeknightMinutes: base.weeknightMinutes ?? 30 };
}

/** First visit: "Send to Coach Maya" (nothing picked is allowed). After that: "Save changes", off until something changed. */
export function foodNotesButton(p: { firstTime: boolean; dirty: boolean; busy: boolean; copy: FoodNotesCopy }): { label: string; enabled: boolean; reason: string | null } {
  if (p.firstTime) return { label: p.busy ? 'Sending…' : p.copy.send, enabled: !p.busy, reason: null };
  if (p.busy) return { label: 'Saving…', enabled: false, reason: null };
  return { label: 'Save changes', enabled: p.dirty, reason: p.dirty ? null : 'Change an answer to save.' };
}
