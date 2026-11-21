import { openTasks, doneTasks, type ClientTask, type IsoDate, type TaskState } from '@caltracker/shared';

// Coach-assigned tasks on the phone (boards TK3, TK4): the Today tile, the "Tasks from Luca" list and the tick with
// Undo. Due / overdue / occurrence rules are the shared ones (packages/shared/src/tasks); this file only adds what the
// phone shows while a tick or an undo is on its way to the server.

/** The coach's first name for "From Luca", or null when it isn't known. */
export function coachFirst(name: string | null | undefined): string | null {
  const first = name?.trim().split(/\s+/)[0];
  return first ? first : null;
}

export const fromLine = (coach: string | null) => (coach ? `From ${coach}` : 'From your coach');
export const listTitle = (coach: string | null) => (coach ? `Tasks from ${coach}` : 'Tasks from your coach');
export const moreLine = (n: number, coach: string | null) => `${n} more ${coach ? `from ${coach}` : 'from your coach'}`;
/** The Undo toast after a tick (TK3): the client knows the coach is told. */
export const undoToastText = (coach: string | null) => `Done · ${coach ?? 'Your coach'} will see it`;

/** How long the Undo toast stays up. */
export const UNDO_MS = 5000;

/**
 * What the phone knows that the last read from the server doesn't yet: ticks just made (`added`, with the occurrence
 * they are for) and undos just made (`removed`), by task id, plus the task the Undo toast is about.
 */
export type TickState = {
  added: Readonly<Record<string, { occurredOn: IsoDate | null; at: string }>>;
  removed: Readonly<Record<string, IsoDate | null>>;
  toast: { taskId: string } | null;
};

export const EMPTY_TICKS: TickState = { added: {}, removed: {}, toast: null };

export type TickAction =
  /** The client ticked a task (the completion is for `occurredOn`). Shows the Undo toast. */
  | { type: 'tick'; taskId: string; occurredOn: IsoDate | null; at: string }
  /** Undo on the toast, or a tap on a done task's tick: it is open again. */
  | { type: 'undo'; taskId: string; occurredOn: IsoDate | null }
  /** The server refused or the network failed: forget what the phone assumed for this task. */
  | { type: 'failed'; taskId: string }
  /** The server's tasks were read again (they now include what was sent): nothing left to assume for this task. */
  | { type: 'settled'; taskId: string }
  | { type: 'hideToast' };

export function tickReducer(state: TickState, action: TickAction): TickState {
  const without = <T>(map: Readonly<Record<string, T>>, id: string): Record<string, T> => {
    const next = { ...map };
    delete next[id];
    return next;
  };
  switch (action.type) {
    case 'tick':
      return {
        added: { ...state.added, [action.taskId]: { occurredOn: action.occurredOn, at: action.at } },
        removed: without(state.removed, action.taskId),
        toast: { taskId: action.taskId },
      };
    case 'undo':
      return {
        added: without(state.added, action.taskId),
        removed: { ...state.removed, [action.taskId]: action.occurredOn },
        toast: state.toast?.taskId === action.taskId ? null : state.toast,
      };
    case 'failed':
      return {
        added: without(state.added, action.taskId),
        removed: without(state.removed, action.taskId),
        toast: state.toast?.taskId === action.taskId ? null : state.toast,
      };
    case 'settled':
      return { ...state, added: without(state.added, action.taskId), removed: without(state.removed, action.taskId) };
    case 'hideToast':
      return { ...state, toast: null };
  }
}

/** The tasks as the client should see them now: the server's, with the ticks and undos still on their way. */
export function withTicks(tasks: readonly ClientTask[], ticks: TickState): ClientTask[] {
  return tasks.map((t) => {
    const added = ticks.added[t.id];
    const removed = t.id in ticks.removed ? ticks.removed[t.id] : undefined;
    if (!added && removed === undefined) return t;
    let completions = t.completions;
    if (removed !== undefined) completions = completions.filter((c) => c.occurredOn !== removed);
    if (added && !completions.some((c) => c.occurredOn === added.occurredOn)) {
      completions = [...completions, { occurredOn: added.occurredOn, completedAt: added.at, completedBy: t.clientId }];
    }
    return { ...t, completions };
  });
}

export type TileModel = { top: TaskState; more: number };

/**
 * The Today tile (TK3): the most urgent open task, and how many more are open. Null when nothing is open (the tile
 * goes away). After a tick the next task takes the top.
 */
export function tileModel(tasks: readonly ClientTask[], ticks: TickState, today: IsoDate): TileModel | null {
  const open = openTasks(withTicks(tasks, ticks), today);
  const top = open[0];
  return top ? { top, more: open.length - 1 } : null;
}

/** The "Tasks from Luca" list (TK4): open (most urgent first) and done (newest first). */
export function listModel(tasks: readonly ClientTask[], ticks: TickState, today: IsoDate): { open: TaskState[]; done: TaskState[] } {
  const seen = withTicks(tasks, ticks);
  return { open: openTasks(seen, today), done: doneTasks(seen, today) };
}

/**
 * Runs each task's sends one after another, in the order they were made, so tick → Undo → tick always ends as the
 * last tap said, whatever the network does. A failed send doesn't stop the ones queued after it. `run` resolves or
 * rejects with its own operation; `isLatest` says whether nothing newer has been queued for that task since.
 */
export function createSerialQueue() {
  const tails = new Map<string, Promise<unknown>>();
  const counts = new Map<string, number>();
  return {
    run<T>(key: string, op: () => Promise<T>): { done: Promise<T>; isLatest: () => boolean } {
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      const done = (tails.get(key) ?? Promise.resolve()).then(op);
      tails.set(key, done.catch(() => undefined));
      return { done, isLatest: () => counts.get(key) === n };
    },
  };
}
