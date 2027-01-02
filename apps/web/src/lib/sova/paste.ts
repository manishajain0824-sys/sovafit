import {
  clientsSaid,
  draftDayName,
  draftFromNotes,
  draftMonthName,
  noteLinesToSend,
  noteQuestions,
  noMarks,
  normalizeSearchText,
  offClientNamed,
  readNotes,
  ReadNoteLinesArgs,
  resolveDay,
  WEEKDAY_WORDS,
  withReadLines,
  type DraftMarks,
  type ExerciseLibrary,
  type IsoDate,
  type LeftOut,
  type NoteChoices,
  type NoteQuestion,
  type NoteSaid,
  type NotesRead,
  type NoteWorkout,
  type UnitsLike,
  type WorkoutDoc,
} from '@caltracker/shared';
import { limitStop, type SovaQuota } from './limits';
import type { ProxyCall } from './loop';
import { firstName, type PersonRow } from './skill-base';
import type { SovaClient } from './tools';
import type { SovaDraft } from './workout';
import type { ConfirmOutcome, WorkoutConfirm } from './workout-cards';

// Pasted program notes in the chat (drawing paste-notes-v2): each step as plain data. The notes are read here, in the
// page, by packages/shared/src/assistant/notes-*.ts; only lines that reader could not read go to the model, once, and
// only after the client is settled. Nothing here writes: workout-confirm.ts does, from the Confirm button.

export type Paste = {
  text: string;
  read: NotesRead;
  /** Every client of this workspace Sova may read, and the ones who switched it off. */
  readable: SovaClient[];
  off: SovaClient[];
  /** The readable clients as rows to pick from. */
  people: PersonRow[];
  lib: ExerciseLibrary;
  /** The week being made: its workouts, as read so far. Null while the coach has to pick one. */
  workouts: NoteWorkout[] | null;
  /** The ids of the workouts the coach wants. */
  picked: string[] | null;
  client: SovaClient | null;
  /** The client was named in the notes, not picked. */
  named: boolean;
  /** Lines no reader could read were left out, by the coach's own tap. */
  leave: boolean;
  /** The one model call for the left-over lines was answered. */
  asked: boolean;
  choices: NoteChoices;
};

export type PasteDraft = {
  key: string;
  doc: WorkoutDoc;
  said: Record<string, NoteSaid>;
  out: LeftOut[];
  /** What Sova changed, when the coach asked for it in the chat. */
  marks?: DraftMarks;
  /** A date, null for any day, undefined while not picked. */
  date?: IsoDate | null | undefined;
  /** The id of the client's copy, made once: a retry never adds it twice. */
  newId: string;
  result?: 'assigned' | 'failed' | 'past' | 'unknown' | undefined;
};
export type PasteSet = {
  paste: Paste;
  client: SovaClient;
  drafts: PasteDraft[];
  /** Left-out lines of workouts with no draft at all. */
  out: LeftOut[];
  /** The workout the arrows show. */
  at: number;
  /** Already in the library: given to one more client. */
  saved?: boolean;
};

export type LeftWhy = 'uses' | 'failed' | 'paused' | 'client' | 'unread';
export type PasteCard =
  | { kind: 'start' }
  | { kind: 'nothing'; paste: Paste }
  | { kind: 'weeks'; paste: Paste }
  | { kind: 'workouts'; paste: Paste }
  /** `some`: only the clients the notes may mean. */
  | { kind: 'who'; paste: Paste; people: PersonRow[]; some: boolean }
  /** The model is to read the left-over lines next: the panel does that and adds the card after it. */
  | { kind: 'send'; paste: Paste }
  | { kind: 'left'; paste: Paste; why: LeftWhy }
  | { kind: 'names'; paste: Paste; questions: NoteQuestion[] }
  | { kind: 'empty'; paste: Paste; out: LeftOut[] }
  | { kind: 'drafts'; set: PasteSet }
  | { kind: 'days'; set: PasteSet }
  | { kind: 'confirm'; set: PasteSet }
  | { kind: 'done'; set: PasteSet }
  | { kind: 'more'; set: PasteSet }
  | { kind: 'cancelled'; set: PasteSet | null }
  | { kind: 'leave'; set: PasteSet; via: 'close' | 'new' };

export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
export const pastedWords = (lines: number) => `Pasted notes, ${plural(lines, 'line')}`;

export function openPaste(text: string, people: PersonRow[], off: SovaClient[], lib: ExerciseLibrary): Paste {
  const readable = people.map((p) => p.client);
  const clients = [...readable, ...off];
  const read = readNotes(text, clients, (name) => 'row' in lib.find(name));
  const said = clientsSaid(text, clients);
  const client = said.length === 1 ? said[0]! : null;
  const weeks = read.weeks.filter((w) => w.workouts.length > 0);
  const workouts = weeks.length === 1 ? weeks[0]!.workouts : null;
  return { text, read: { ...read, weeks }, readable, off, lib, people, workouts, picked: null, client, named: !!client, leave: false, asked: false, choices: {} };
}

/** The workouts that are being made. */
export const wanted = (p: Paste): NoteWorkout[] => (p.workouts ?? []).filter((w) => !p.picked || p.picked.includes(w.id));
export const exercisesRead = (p: Paste): number => wanted(p).reduce((n, w) => n + w.rows.length, 0);
export const isOff = (p: Paste, c: SovaClient): boolean => p.off.some((x) => x.id === c.id);
export const leftLines = (p: Paste) => wanted(p).flatMap((w) => w.left.filter((l) => l.why === 'unread'));
const linesIn = (ws: readonly NoteWorkout[]) => ws.some((w) => w.rows.length > 0 || w.left.length > 0);

/**
 * The next card, in one fixed order: the week, the workouts and the client, then the lines for the model, then the
 * names, then the drafts. Each answer goes back in here, so no step can be passed by.
 */
export function nextPaste(p: Paste, units: UnitsLike, makeId: () => string): PasteCard {
  if (p.read.weeks.length === 0) return { kind: 'nothing', paste: p };
  if (!p.workouts) return { kind: 'weeks', paste: p };
  // Nothing with sets in it: not worth a question, and never sent.
  if (!p.asked && !p.workouts.some((w) => w.rows.length > 0)) return { kind: 'nothing', paste: p };
  if (!linesIn(p.workouts)) return { kind: 'nothing', paste: p };
  if (p.workouts.length > 1 && !p.picked) return { kind: 'workouts', paste: p };
  if (!p.client) return whoCard(p);
  const left = leftLines(p);
  if (left.length > 0 && !p.leave) {
    if (isOff(p, p.client)) return { kind: 'left', paste: p, why: 'client' };
    return p.asked ? { kind: 'left', paste: p, why: 'unread' } : { kind: 'send', paste: p };
  }
  const questions = noteQuestions(wanted(p), p.lib).filter((q) => !p.choices[q.key]);
  if (questions.length > 0) return { kind: 'names', paste: p, questions };
  const drafts: PasteDraft[] = [];
  const out: LeftOut[] = [];
  for (const w of wanted(p)) {
    const made = draftFromNotes(w, p.choices, p.lib, units, makeId);
    if (!made.draft) out.push(...made.out);
    else drafts.push({ key: w.id, doc: made.draft.doc, said: made.draft.said, out: made.out, newId: makeId() });
  }
  return drafts.length === 0 ? { kind: 'empty', paste: p, out } : { kind: 'drafts', set: { paste: p, client: p.client, drafts, out, at: 0 } };
}

export function whoCard(p: Paste): Extract<PasteCard, { kind: 'who' }> {
  const some = p.client ? [] : clientsSaid(p.text, p.readable);
  return { kind: 'who', paste: p, people: some.length > 0 ? p.people.filter((r) => some.some((c) => c.id === r.client.id)) : p.people, some: some.length > 0 };
}

const TOOL = 'read_note_lines';

/**
 * The one model call: the left-over lines of the chosen workouts, client names taken out, under the name of the client
 * they are for, so the proxy refuses them once that client switched Sova off. Anything but a good answer loses nothing.
 */
export async function askForLines(
  p: Paste,
  ctx: { today: IsoDate; proxy: ProxyCall; off: () => Promise<SovaClient[]>; id: string; quota: SovaQuota | null; now: () => number },
): Promise<{ paste: Paste; why: LeftWhy | null; quota?: SovaQuota }> {
  const stopped = (q: SovaQuota | null): LeftWhy | null => {
    const stop = limitStop(q, ctx.now());
    return !stop ? null : q?.reached === 'paused' ? 'paused' : 'uses';
  };
  const before = stopped(ctx.quota);
  if (before) return { paste: p, why: before };
  const client = p.client;
  if (!client) return { paste: p, why: 'failed' };
  let off: SovaClient[];
  try {
    off = await ctx.off();
  } catch {
    return { paste: p, why: 'failed' };
  }
  if (off.some((c) => c.id === client.id)) return { paste: { ...p, off }, why: 'client' };
  const sent = noteLinesToSend(wanted(p), [...p.readable, ...p.off, ...off]);
  if (sent.lines.length === 0) return { paste: { ...p, asked: true }, why: null };
  const res = await ctx.proxy({ today: ctx.today, question: ctx.id, clients: [client.id], notes: { client_id: client.id }, messages: [{ role: 'user', content: sent.body }] });
  const quota = res.quota ? { quota: res.quota } : {};
  if (!res.ok) return { paste: p, why: res.code === 'client_off' ? 'client' : (stopped(res.quota ?? null) ?? 'failed'), ...quota };
  const call = res.reply.content.find((b) => b.type === 'tool_use' && b.name === TOOL);
  const args = call?.type === 'tool_use' ? ReadNoteLinesArgs.safeParse(call.input) : null;
  if (!args?.success) return { paste: p, why: 'failed', ...quota };
  return { paste: { ...p, asked: true, workouts: withReadLines(p.workouts ?? [], sent, args.data) }, why: null, ...quota };
}

/** Another client named in words this client would read: those workouts wait until the notes are changed. */
export function namesAnother(set: PasteSet): string | null {
  const { paste, client } = set;
  const others = [...paste.readable, ...paste.off].filter((c) => c.id !== client.id);
  for (const d of set.drafts) {
    const words = [d.doc.name, d.doc.notes ?? '', ...d.doc.sections.map((s) => s.name), ...d.doc.blocks.flatMap((b) => b.exercises.map((e) => e.note ?? ''))];
    for (const text of words) {
      const who = text ? offClientNamed(text, others, [client]) : null;
      if (who) return firstName(who.name);
    }
  }
  return null;
}

/** A weekday in the notes fills that day in; "Day 1" never does. */
export function withDays(set: PasteSet, today: IsoDate): PasteSet {
  return {
    ...set,
    at: 0,
    drafts: set.drafts.map((d) => {
      if (d.date !== undefined && (d.date === null || d.date >= today)) return d;
      const weekday = set.saved ? null : set.paste.workouts?.find((w) => w.id === d.key)?.weekday;
      const day = weekday == null ? null : resolveDay(WEEKDAY_WORDS[weekday]!, today);
      return { ...d, date: day?.ok ? day.date : undefined };
    }),
  };
}

const short = (date: IsoDate) => draftDayName(date).split(' ').slice(0, 2).join(' ');
/** "Friday 8", "Any day" or "no day yet". */
export const dayShort = (d: Pick<PasteDraft, 'date'>): string => (d.date === undefined ? 'no day yet' : d.date === null ? 'Any day' : short(d.date));
export const daysLine = (set: PasteSet): string => set.drafts.map((d) => `${d.doc.name} ${d.date === undefined ? 'not yet' : dayShort(d)}`).join(' · ');

/** "Monday 4 to Friday 8 January", "Monday 4 January", "Any day". */
export function rangeWords(set: PasteSet): string {
  const dates = [...new Set(set.drafts.flatMap((d) => (d.date ? [d.date] : [])))].sort();
  const any = set.drafts.some((d) => d.date === null);
  if (dates.length === 0) return 'Any day';
  const a = dates[0]!;
  const b = dates.at(-1)!;
  const range = a === b ? draftDayName(a) : `${draftMonthName(a) === draftMonthName(b) ? short(a) : draftDayName(a)} to ${draftDayName(b)}`;
  return any ? `${range}, and any day` : range;
}

export type Planned = { date: IsoDate; name: string }[];
/** "Jordan already has Upper body on Monday. This adds a second workout." Also for two of these on one day. */
export function takenLines(set: PasteSet, planned: Planned): string[] {
  const who = firstName(set.client.name);
  const waiting = set.drafts.filter((d) => d.result !== 'assigned');
  const dates = [...new Set(waiting.flatMap((d) => (d.date ? [d.date] : [])))].sort();
  return dates.flatMap((date) => {
    const has = planned.filter((w) => w.date === date).map((w) => w.name);
    const mine = waiting.filter((d) => d.date === date);
    const day = draftDayName(date).split(' ').slice(0, 2).join(' ');
    return [
      ...(has.length ? [`${who} already has ${has.join(' and ')} on ${day}. This adds ${has.length === 1 && mine.length === 1 ? 'a second workout' : `${mine.length === 1 ? 'another workout' : `${mine.length} more`}`}.`] : []),
      ...(mine.length > 1 ? [`${mine.map((d) => d.doc.name).join(' and ')} are both on ${day}.`.replace(' are both', mine.length > 2 ? ' are all' : ' are both')] : []),
    ];
  });
}

export const pastePayload = (set: PasteSet, d: PasteDraft): WorkoutConfirm => ({ doc: d.doc, date: d.date ?? null, targets: [{ clientId: set.client.id, newId: d.newId }] });

export function withResult(set: PasteSet, key: string, outcome: ConfirmOutcome): PasteSet {
  const result = outcome.kind === 'assigned' ? 'assigned' : outcome.kind === 'unknown' ? 'unknown' : outcome.kind === 'failed' && outcome.why === 'past_day' ? 'past' : 'failed';
  return { ...set, drafts: set.drafts.map((d) => (d.key === key ? { ...d, result } : d)) };
}

const list = (names: string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`);
/** What a stopped Confirm says: how many went through, and which did not. Null when nothing was tried. */
export function partWords(set: PasteSet): string | null {
  if (!set.drafts.some((d) => d.result && d.result !== 'assigned')) return null;
  const done = set.drafts.filter((d) => d.result === 'assigned');
  const unsure = set.drafts.find((d) => d.result === 'unknown');
  const rest = set.drafts.filter((d) => d.result !== 'assigned' && d !== unsure);
  if (done.length === 0 && !unsure) return 'Couldn’t save or assign. Nothing changed.';
  const not = rest.length ? `${list(rest.map((d) => d.doc.name))} ${rest.length === 1 ? 'was' : 'were'} not.` : '';
  return [`${done.length} of ${set.drafts.length} assigned.`, unsure ? `${unsure.doc.name} got no answer.` : '', not].filter(Boolean).join(' ');
}

/** The same saved workouts for one more client: new copies, no days yet. */
export const forAnother = (set: PasteSet, client: SovaClient, makeId: () => string): PasteSet => ({
  ...set,
  client,
  saved: true,
  at: 0,
  drafts: set.drafts.filter((d) => d.result === 'assigned').map((d): PasteDraft => ({ key: d.key, doc: d.doc, said: d.said, out: [], newId: makeId() })),
  out: [],
});

export const removeWorkout = (set: PasteSet, key: string): PasteSet => {
  const drafts = set.drafts.filter((d) => d.key !== key);
  return drafts.length === 0 ? set : { ...set, drafts, at: Math.min(set.at, drafts.length - 1) };
};

/** Workouts that still need a day or a Confirm: what was assigned is never given again. */
export const unsent = (set: PasteSet): PasteDraft[] => set.drafts.filter((d) => d.result !== 'assigned');
/** Something was sent: from here it is only tried again or stopped, never edited. */
export const begun = (set: PasteSet): boolean => set.drafts.some((d) => d.result === 'assigned' || d.result === 'unknown');

/** One draft as the chat's own workout draft, so "make it shorter" works on it like on any other. */
export function asSovaDraft(set: PasteSet): SovaDraft | null {
  const d = set.drafts[0];
  if (!d || set.drafts.length !== 1 || set.saved || begun(set) || isOff(set.paste, set.client)) return null;
  return { doc: d.doc, base: d.doc, marks: noMarks(), revised: false, clients: [set.client], tainted: false, ids: {} };
}
/** What Sova made of it: what the notes said stays with each exercise that is still there. */
export function fromSovaDraft(set: PasteSet, draft: SovaDraft): PasteSet | null {
  const d = set.drafts[0];
  if (!d || draft.tainted || draft.clients.length !== 1 || draft.clients[0]!.id !== set.client.id) return null;
  return { ...set, drafts: [{ ...d, doc: draft.doc, marks: draft.marks }] };
}

/** The drafts leaving the chat would lose. */
export function pasteToLose(cards: readonly PasteCard[]): PasteSet | null {
  const last = cards.at(-1);
  if (!last || !('set' in last) || !last.set || last.kind === 'done' || last.kind === 'cancelled' || last.kind === 'more' || last.set.saved) return null;
  return last.set.drafts.every((d) => d.result === 'assigned') ? null : last.set;
}

/** "Cancel", "looks good" while a card of pasted notes is open: no model needed. A "yes" never confirms. */
export function typedPasteStep(text: string, card: PasteCard | undefined): 'cancel' | 'days' | null {
  if (!card || card.kind === 'start' || card.kind === 'nothing' || card.kind === 'done' || card.kind === 'cancelled' || card.kind === 'leave') return null;
  const t = normalizeSearchText(text);
  if (t === 'cancel') return 'cancel';
  return card.kind === 'drafts' && !isOff(card.set.paste, card.set.client) && namesAnother(card.set) === null && (t === 'looks good' || t === 'pick a day' || t === 'pick days') ? 'days' : null;
}

/** The quiet line on a card that is no longer the live one. */
export function pasteStale(card: PasteCard, next: PasteCard | undefined): string {
  if (!next) return 'Continued below';
  if (next.kind === 'cancelled') return 'Cancelled';
  if (next.kind === 'done') return card.kind === 'confirm' ? 'Assigned. This card is closed.' : 'Done, see below';
  if (card.kind === 'days' && next.kind === 'confirm') return 'Done, see below';
  if (card.kind === 'who' || card.kind === 'weeks' || card.kind === 'more') return 'Answered';
  return 'Replaced by a newer draft';
}
