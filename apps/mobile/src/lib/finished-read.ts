// The one way a screen's list ends a Done ✓ note (FinishedNote, kept in the log store). A screen never judges the
// notes itself: it hands its read of a server list to the notes desk (through one of the four reads in notesReads,
// at the end of this file), which takes what is off the phone BEFORE the read's answer can be newer than an upload, and applies
// notesAfterRead to the answer. So no page can use the rule halfway (the snapshot after the read, an answer from a
// saved copy, a day the server never confirmed).
import { notesAfterRead, type FinishedNote, type NotesRead } from './active-log-logic';
import type { LogStore } from './log-store';
import { carryOn } from './set-aside';

type Listed = readonly { id: string; status: string }[];
type NotesStore = Pick<LogStore, 'finishedOffPhone' | 'updateFinished'>;

/** What a read's answer says to the notes: the planned workout ids it asked the server about, and the logs it lists. */
export type NotesAnswer = { covered: readonly string[]; listed: Listed };

export type JudgedRead<T> = {
  value: T;
  /** The notes kept after this read; null when it judged nothing (not from the server, nothing off the phone, or storage failed). */
  judged: Promise<FinishedNote[] | null>;
};

/**
 * Runs `read` and gives its value back as soon as it answers (a failure is thrown on unchanged, and judges nothing).
 * `answer` says what that value tells the notes, or null when it did not come from the server just now (the saved
 * copy stood in, no signal). The notes are judged after the value is handed back, so a screen never waits on it.
 * `asked`: the logs off the phone (store.finishedOffPhone), asked for before `read` is called.
 */
async function judging<T>(o: {
  asked: Promise<{ store: NotesStore; ids: string[] } | null>;
  kind: NotesRead['kind'];
  read: () => Promise<T>;
  answer: (value: T) => NotesAnswer | null;
  onError: (e: unknown) => void;
}): Promise<JudgedRead<T>> {
  const value = await o.read();
  const judge = async (): Promise<FinishedNote[] | null> => {
    const said = o.answer(value);
    const asked = await o.asked;
    if (!said || !asked || asked.ids.length === 0) return null;
    const read: NotesRead = { kind: o.kind, asked: asked.ids, covered: said.covered, listed: said.listed };
    return asked.store.updateFinished((notes) => notesAfterRead(notes, read));
  };
  return { value, judged: carryOn(judge, null, o.onError) };
}

/**
 * Where the screens' reads meet the signed-in person's log store. The provider (use-active-log.tsx) makes that store
 * in an effect, and a screen's own effect runs BEFORE its parent's: on a cold start Today's first read goes out when
 * no store exists yet. Such a read used to judge nothing, so a workout discarded on another phone stayed Done after
 * a relaunch. Here it waits for the store of the person it was made for: `open` asks the store what is off the phone
 * in the same step that hands it over, which the provider does before it starts the sync. Nothing has uploaded in
 * this run of the app by then, so that snapshot is as good as one taken when the read went out.
 */
export function createNotesDesk(onError: (e: unknown) => void) {
  let opened: { userId: string; store: NotesStore } | null = null;
  let waiting: { userId: string; hand: (asked: Promise<{ store: NotesStore; ids: string[] } | null> | null) => void }[] = [];
  const snapshot = (store: NotesStore) => carryOn(async () => ({ store, ids: await store.finishedOffPhone() }), null, onError);
  return {
    /** The provider, once `userId`'s store exists and before its sync starts. Reads waiting for that person get their snapshot now. */
    open(userId: string, store: NotesStore): void {
      opened = { userId, store };
      const were = waiting;
      waiting = [];
      // A read made for someone else (signed out and in again meanwhile) judges nothing.
      for (const w of were) w.hand(w.userId === userId ? snapshot(store) : null);
    },
    /** The provider, when that person's store is put away (signed out, or another person). */
    close(store: NotesStore): void {
      if (opened?.store === store) opened = null;
    },
    /**
     * A screen's read, for the person signed in when it starts (`userId`; null: nobody, the read is only run).
     * Gives the read's value back unchanged, or throws its failure.
     */
    read<T>(userId: string | null, kind: NotesRead['kind'], read: () => Promise<T>, answer: (value: T) => NotesAnswer | null): Promise<JudgedRead<T>> {
      if (!userId) return judging({ asked: Promise.resolve(null), kind, read, answer, onError });
      const asked =
        opened?.userId === userId
          ? snapshot(opened.store)
          : new Promise<{ store: NotesStore; ids: string[] } | null>((resolve) => waiting.push({ userId, hand: (a) => resolve(a) }));
      return judging({ asked, kind, read, answer, onError });
    },
  };
}

export type NotesDesk = ReturnType<typeof createNotesDesk>;

/** The provider's finishedRead: the desk's read for the person signed in, giving just the value. */
export type FinishedRead = <T>(kind: NotesRead['kind'], read: () => Promise<T>, answer: (value: T) => NotesAnswer | null) => Promise<T>;

// What each of the four reads of logs from the server tells the notes.

type TodayLoaded = { kind: 'first-time' } | { kind: 'today'; workouts: readonly { id: string }[]; logs: Listed; offline: boolean; logsStale?: boolean };
type WeekLoaded = { week: readonly { doc: { id: string } }[]; logs: Listed; offline: boolean; saved?: boolean; logsFresh?: boolean };

/**
 * What a loaded Today (today-load.ts TodayData) tells the notes: today's workouts and their logs, only when both
 * were read from the server just now. Never the saved copy (no signal) nor saved logs standing in.
 */
export function todayNotesAnswer(next: TodayLoaded): NotesAnswer | null {
  if (next.kind !== 'today' || next.offline || next.logsStale) return null;
  return { covered: next.workouts.map((w) => w.id), listed: next.logs };
}

/**
 * What a loaded week (week-load.ts WeekData) tells the notes: the week's workouts and their logs, only when the logs
 * were read from the server just now (not the saved week, drawn first or with no signal, nor saved logs standing in).
 */
export function weekNotesAnswer(next: WeekLoaded): NotesAnswer | null {
  if (next.offline || next.saved || !next.logsFresh) return null;
  return { covered: next.week.map((w) => w.doc.id), listed: next.logs };
}

/**
 * The only reads the provider hands to the screens (useActiveLog().finishedRead), so a screen cannot judge the notes
 * with an answer of its own: each one is tested by what it does (finished-notes.test.ts).
 */
export function notesReads(judge: FinishedRead) {
  return {
    /** Today's load. */
    today: <T extends TodayLoaded>(load: () => Promise<T>): Promise<T> => judge('planned', load, todayNotesAnswer),
    /** The Workouts tab's load of a week. */
    week: <T extends WeekLoaded>(load: () => Promise<T>): Promise<T> => judge('planned', load, weekNotesAnswer),
    /** The logs done instead of these planned workouts. */
    swapLogs: <Row extends Listed[number]>(ids: readonly string[], fetchSwapLogs: (ids: readonly string[]) => Promise<Row[]>): Promise<Row[]> =>
      judge('swap', () => fetchSwapLogs(ids), (rows) => ({ covered: ids, listed: rows })),
    /**
     * Preview's logs of one workout's day, handed back as soon as they answer. Preview draws the copy saved on the
     * phone first, and a saved copy may carry an old day (the coach moved the workout since): that day's logs say
     * nothing about the workout. So the answer reaches the notes only once `server`, the workout as the server has
     * it in this same load (null: missing, or the saved copy stood in), is this workout on this day.
     */
    previewLogs: <Row extends Listed[number]>(o: {
      workoutId: string;
      day: string;
      fetchLogs: (day: string) => Promise<Row[]>;
      server: Promise<{ doc: { id: string }; scheduledOn: string } | null>;
    }): Promise<Row[]> =>
      new Promise<Row[]>((resolve, reject) => {
        const read = () => {
          const logs = o.fetchLogs(o.day);
          logs.then(resolve, reject);
          return Promise.all([logs, o.server]);
        };
        // The logs themselves are handed on above; a failure here (the logs' read) only means nothing is judged.
        void judge('planned', read, ([rows, server]) =>
          server?.doc.id === o.workoutId && server.scheduledOn === o.day ? { covered: [o.workoutId], listed: rows } : null,
        ).catch(() => undefined);
      }),
  };
}

export type NotesReads = ReturnType<typeof notesReads>;
