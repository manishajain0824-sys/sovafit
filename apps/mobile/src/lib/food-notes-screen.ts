// Food notes (screen 4) wording and button state, kept out of the screen so they are unit-tested.
import { EMPTY_FOOD_NOTES, FOOD_NOTE_OWN_LENGTH, FOOD_NOTE_OWN_MAX, addFoodNoteOwn, type FoodNoteOwnError, type FoodNoteOwnRow, type FoodNotes } from '@caltracker/shared';

/** What the inline field says when a typed item is refused (a blank one just closes the field). */
export function ownItemProblem(err: FoodNoteOwnError): string | null {
  switch (err) {
    case 'blank':
      return null;
    case 'too_long':
      return `Up to ${FOOD_NOTE_OWN_LENGTH} characters.`;
    case 'duplicate':
      return 'You’ve added that already.';
    case 'full':
      return `You can add up to ${FOOD_NOTE_OWN_MAX} of your own here.`;
  }
}

export type FoodNotesCopy = { prompt: string; intro: string; footnote: string; send: string; sent: string; clear: string; clearTitle: string; clearBody: string; cleared: string };

/** The coach by first name ("Coach Maya"), or "your coach". Never a gendered pronoun: the app doesn't know it, so it repeats the name. */
export function foodNotesCopy(coachName: string | null): FoodNotesCopy {
  const who = coachName ? `Coach ${coachName}` : 'your coach';
  const Who = coachName ? who : 'Your coach';
  return {
    /** The Food tab card under Today's plan, shown until notes are sent (MJ, 20 Dec, Q1). */
    prompt: `Tell ${who} what you eat · 30 seconds`,
    intro: `Tell ${who} once. Every plan ${who} builds for you starts from this. About 30 seconds.`,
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

/**
 * Whether the Food tab shows the one-line Food notes card (MJ, 20 Dec, Q1): only when notes are known to be unsent
 * (null = unknown or the check failed: no card), in the day view, once the plan has loaded.
 */
export function showFoodNotesPrompt({ sent, weekView, loading }: { sent: boolean | null; weekView: boolean; loading: boolean }): boolean {
  return sent === false && !weekView && !loading;
}

/** Text typed in an "add your own" field and not yet confirmed with Enter, by row. */
export type PendingOwn = Partial<Record<FoodNoteOwnRow, string>>;

export const hasPendingOwn = (p: PendingOwn): boolean => Object.values(p).some((t) => (t ?? '').trim() !== '');

/**
 * Send must not drop what is typed but not yet added ("kiwi" in the can't-eat field): each typed item is added the way Enter
 * would. A blank or already-added item is skipped; any other refusal stops the send and says which row and why.
 */
export function commitPendingOwn(notes: FoodNotes, pending: PendingOwn): { notes: FoodNotes; error: { row: FoodNoteOwnRow; text: string } | null } {
  let out = notes;
  for (const row of Object.keys(pending) as FoodNoteOwnRow[]) {
    const typed = pending[row] ?? '';
    if (typed.trim() === '') continue;
    const r = addFoodNoteOwn(out, row, typed);
    if (r.error === 'duplicate' || r.error === 'blank') continue;
    if (r.error) return { notes, error: { row, text: ownItemProblem(r.error) ?? '' } };
    out = r.notes;
  }
  return { notes: out, error: null };
}
