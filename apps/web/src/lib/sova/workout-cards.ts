import { addDays, draftDayName, duplicateWorkoutDoc, noMarks, normalizeSearchText, resolveDay, WEEKDAY_WORDS, type IsoDate, type WorkoutDoc } from '@caltracker/shared';
import type { SovaClient } from './tools';
import type { SovaDraft, WorkoutStep } from './workout';

// The steps of the workout card in the chat (drawing workout-v2), as plain data. Every tap on a card is handled here
// or in the card itself: none of them asks the model, so the daily question limit never stops a coach half way.

export type WorkoutCard =
  | Exclude<WorkoutStep, { kind: 'draft' }>
  | { kind: 'draft'; draft: SovaDraft; lead: string }
  | { kind: 'day'; draft: SovaDraft }
  | { kind: 'confirm'; draft: SovaDraft; date: IsoDate | null }
  | { kind: 'clients'; people: { client: SovaClient; line: string }[]; draft: SovaDraft | null }
  | { kind: 'more'; people: SovaClient[]; draft: SovaDraft }
  | { kind: 'cancelled'; draft: SovaDraft }
  | { kind: 'done'; draft: SovaDraft; date: IsoDate | null }
  | { kind: 'leave'; draft: SovaDraft; via: 'close' | 'new' };

/** What the Confirm button sends (workout-confirm.ts), and what comes back. */
export type WorkoutConfirm = {
  doc: WorkoutDoc;
  /** Null: any day. */
  date: IsoDate | null;
  /** The ids of the copies are made with the card, so a second press or a retry stores nothing twice. */
  targets: { clientId: string; newId: string }[];
};

export type ConfirmOutcome =
  | { kind: 'assigned' }
  /** These clients switched Sova off: nothing was written. */
  | { kind: 'off'; clientIds: string[] }
  /** The database refused: nothing was written. */
  | { kind: 'failed'; why?: 'past_day' }
  /** No answer: it may or may not have gone through. */
  | { kind: 'unknown' };

export const FIRST_LEAD = 'Here is a draft from your exercise library. Tap an exercise to edit it, or just tell me.';

const first = (name: string) => name.split(' ')[0] || name;
/** "Jordan", "Jordan and Sam", "3 clients". */
export const whoWords = (clients: readonly SovaClient[]): string =>
  clients.length === 1 ? first(clients[0]!.name) : clients.length === 2 ? clients.map((c) => first(c.name)).join(' and ') : `${clients.length} clients`;

const print = (d: SovaDraft) => JSON.stringify(d.doc);
/** In the library exactly as it is now. */
export const isSaved = (d: SovaDraft): boolean => d.saved === true && d.sent === print(d);
export const isChanged = (d: SovaDraft): boolean => print(d) !== JSON.stringify(d.base);

export const givenKey = (clientId: string, date: IsoDate | null) => `${clientId}|${date ?? 'any'}`;
export const isGiven = (d: SovaDraft, date: IsoDate | null): boolean => !changedSinceSent(d) && d.clients.every((c) => d.given?.includes(givenKey(c.id, date)));
const changedSinceSent = (d: SovaDraft) => d.sent !== undefined && d.sent !== print(d);

/** The card an answer of the skill opens with. */
export function cardFor(step: WorkoutStep): WorkoutCard {
  if (step.kind !== 'draft') return step;
  const { draft, go } = step;
  if (go === 'confirm' && draft.day !== undefined) return confirmCard(draft, draft.day, () => crypto.randomUUID());
  if (go === 'day') return { kind: 'day', draft };
  return { kind: 'draft', draft, lead: draft.revised ? 'Done.' : FIRST_LEAD };
}

/**
 * The Confirm card for a day. The ids of the copies are made here, once per client and day. A workout changed after it
 * was sent is a new workout with new ids: the one in the library is never touched.
 */
export function confirmCard(draft: SovaDraft, date: IsoDate | null, makeId: () => string): Extract<WorkoutCard, { kind: 'confirm' }> {
  let d: SovaDraft = { ...draft, day: date };
  if (changedSinceSent(d)) {
    const doc = { ...duplicateWorkoutDoc(d.doc, makeId), name: d.doc.name };
    d = { doc, base: doc, marks: noMarks(), revised: false, clients: d.clients, day: date, tainted: d.tainted, ids: {} };
  }
  const ids = { ...d.ids };
  for (const c of d.clients) ids[givenKey(c.id, date)] ??= makeId();
  return { kind: 'confirm', date, draft: { ...d, ids } };
}

export const confirmPayload = (draft: SovaDraft, date: IsoDate | null): WorkoutConfirm => ({
  doc: draft.doc,
  date,
  targets: draft.clients.flatMap((c) => {
    const newId = draft.ids[givenKey(c.id, date)];
    return newId ? [{ clientId: c.id, newId }] : [];
  }),
});

/** The draft after Confirm was pressed and answered. */
export function afterConfirm(draft: SovaDraft, date: IsoDate | null, outcome: ConfirmOutcome): SovaDraft {
  const sent = { ...draft, sent: print(draft) };
  if (outcome.kind === 'unknown') return { ...sent, unsure: true };
  if (outcome.kind === 'off') return { ...sent, clients: draft.clients.filter((c) => !outcome.clientIds.includes(c.id)) };
  if (outcome.kind !== 'assigned') return sent;
  return { ...sent, saved: true, unsure: false, given: [...new Set([...(draft.given ?? []), ...draft.clients.map((c) => givenKey(c.id, date))])] };
}

export const cancelWords = (d: SovaDraft): string =>
  d.unsure ? 'Cancelled. The last try got no answer, so check the calendar: it may have been assigned.' : isSaved(d) ? 'Cancelled. The workout stays in your library.' : 'Cancelled. Nothing saved.';

/** The coach's side of picking a day: "Thursday", or the full day when it is not in the next week. */
export function dayWords(date: IsoDate | null, today: IsoDate): string {
  if (date === null) return 'Any day';
  const full = draftDayName(date);
  return date < addDays(today, 7) ? full.split(' ')[0]! : full;
}

/** What a few exact words mean while a draft is open: no question to the model needed. A "yes" never confirms. */
export function typedStep(text: string, card: WorkoutCard | undefined, today: IsoDate): { to: 'cancel' } | { to: 'day' } | { to: 'confirm'; date: IsoDate | null } | null {
  if (!card || (card.kind !== 'draft' && card.kind !== 'day' && card.kind !== 'confirm')) return null;
  const t = normalizeSearchText(text).replace(/^on /, '').replace(/ instead$/, '');
  if (t === 'cancel') return { to: 'cancel' };
  if (card.kind === 'draft' && (t === 'looks good' || t === 'pick a day')) return { to: 'day' };
  if (t === 'any day') return { to: 'confirm', date: null };
  if (t === 'today' || t === 'tomorrow' || (WEEKDAY_WORDS as readonly string[]).includes(t)) {
    const day = resolveDay(t, today);
    return day.ok ? { to: 'confirm', date: day.date } : null;
  }
  return null;
}

/** The quiet line on a card that is no longer the live one. */
export function staleLine(card: WorkoutCard, next: WorkoutCard | undefined, today: IsoDate): string {
  if (!next) return '';
  if (card.kind === 'ask' || card.kind === 'which' || card.kind === 'nobody' || card.kind === 'missing' || card.kind === 'clients') return 'Answered';
  if (next.kind === 'draft') return 'Replaced by a newer draft';
  if (card.kind === 'confirm' && next.kind === 'confirm') return `Replaced by “${dayWords(next.date, today)}”`;
  if (card.kind === 'confirm' && next.kind === 'done') return 'Confirmed';
  if (next.kind === 'cancelled') return 'Cancelled';
  return 'Continued below';
}

/** The draft the chat is working on: the last card's. Unsaved and not cancelled, it is what leaving would lose. */
export const currentDraft = (cards: readonly WorkoutCard[]): SovaDraft | null => {
  for (let i = cards.length - 1; i >= 0; i--) {
    const c = cards[i]!;
    if ('draft' in c && c.draft) return c.draft;
  }
  return null;
};
export function draftToLose(cards: readonly WorkoutCard[]): SovaDraft | null {
  const last = cards.at(-1);
  if (!last || last.kind === 'cancelled' || last.kind === 'done') return null;
  const d = currentDraft(cards);
  return d && !isSaved(d) ? d : null;
}
