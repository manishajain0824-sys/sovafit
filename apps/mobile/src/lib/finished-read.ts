// The one way a screen's list ends a Done ✓ note (FinishedNote, kept in the log store). A screen never judges the
// notes itself: it hands its read of a server list to readJudgingNotes, which takes what is off the phone BEFORE the
// read goes out and applies notesAfterRead to the answer. So no page can use the rule halfway (the snapshot after
// the read, or an answer from a saved copy).
import { notesAfterRead, type FinishedNote, type NotesRead } from './active-log-logic';
import type { LogStore } from './log-store';
import { carryOn } from './set-aside';

/** What a read's answer says to the notes: the planned workout ids it asked the server about, and the logs it lists. */
export type NotesAnswer = { covered: readonly string[]; listed: readonly { id: string; status: string }[] };

type Listed = readonly { id: string; status: string }[];

/**
 * What a loaded Today (today-load.ts TodayData) tells the notes: today's workouts and their logs, only when both
 * were read from the server just now. Never the saved copy (no signal) nor saved logs standing in.
 */
export function todayNotesAnswer(
  next: { kind: 'first-time' } | { kind: 'today'; workouts: readonly { id: string }[]; logs: Listed; offline: boolean; logsStale?: boolean },
): NotesAnswer | null {
  if (next.kind !== 'today' || next.offline || next.logsStale) return null;
  return { covered: next.workouts.map((w) => w.id), listed: next.logs };
}

/**
 * What a loaded week (week-load.ts WeekData) tells the notes: the week's workouts and their logs, only when the logs
 * were read from the server just now (not the saved week, drawn first or with no signal, nor saved logs standing in).
 */
export function weekNotesAnswer(next: { week: readonly { doc: { id: string } }[]; logs: Listed; offline: boolean; saved?: boolean; logsFresh?: boolean }): NotesAnswer | null {
  if (next.offline || next.saved || !next.logsFresh) return null;
  return { covered: next.week.map((w) => w.doc.id), listed: next.logs };
}

export type JudgedRead<T> = {
  value: T;
  /** The notes kept after this read; null when it judged nothing (not from the server, nothing off the phone, or storage failed). */
  judged: Promise<FinishedNote[] | null>;
};

/**
 * Runs `read` and gives its value back as soon as it answers (a failure is thrown on unchanged, and judges nothing).
 * `answer` says what that value tells the notes, or null when it did not come from the server just now (the saved
 * copy stood in, no signal). The notes are judged after the value is handed back, so a screen never waits on it.
 */
export async function readJudgingNotes<T>(o: {
  store: Pick<LogStore, 'finishedOffPhone' | 'updateFinished'>;
  kind: NotesRead['kind'];
  read: () => Promise<T>;
  answer: (value: T) => NotesAnswer | null;
  onError: (e: unknown) => void;
}): Promise<JudgedRead<T>> {
  // Queued in the store before the read goes out: the logs that have left the phone by now are on the server.
  const asked = carryOn(() => o.store.finishedOffPhone(), [], o.onError);
  const value = await o.read();
  const judge = async (): Promise<FinishedNote[] | null> => {
    const said = o.answer(value);
    const ids = await asked;
    if (!said || ids.length === 0) return null;
    const read: NotesRead = { kind: o.kind, asked: ids, covered: said.covered, listed: said.listed };
    return o.store.updateFinished((notes) => notesAfterRead(notes, read));
  };
  return { value, judged: carryOn(judge, null, o.onError) };
}
