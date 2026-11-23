// Form answers, progress and the send, written on the phone and kept until the server has them (boards QN6, QN7: "Saves
// as you go", "Works offline and syncs later"). Same rules as the message outbox and the food queue: the phone's copy is
// the truth until a send succeeds, no signal retries with backoff (5 s, 15 s, 60 s, then 300 s), and the queue survives
// a restart in AsyncStorage (injected, so tests use a map).
//
// Order: operations go oldest first, one at a time, so answers land in tap order and the send goes last, after every
// answer before it. A newer tap on the same question replaces the older one still waiting (last write wins) and moves
// to the end of the line; progress keeps only its newest value. Repeats are safe: an answer is keyed by (form,
// question) on the server, progress is a plain value, and sending an already-sent form again changes nothing.
//
// A refusal from the server (the form was sent from another phone, deleted by the coach, the client removed) can never
// succeed by retrying: the operation is dropped and reported (onRefused), so the queue never sticks.
//
// Health answers are sensitive: nothing here logs or reports a value.
import type { FormAnswer } from '@caltracker/shared';
import { RETRY_BACKOFF_MS } from './log-sync';
import type { KeyValueStorage } from './log-store';

type Base = { opId: string; formId: string };
export type FormOp =
  | (Base & { kind: 'answer'; questionId: string; value: FormAnswer })
  | (Base & { kind: 'progress'; progress: number })
  | (Base & { kind: 'submit' });

/** What a send throws when the server answered no (as opposed to no signal, which is any other error). */
export class FormRefusedError extends Error {
  constructor(readonly code: string) {
    super('refused');
    this.name = 'FormRefusedError';
  }
}

export const formQueueKey = (userId: string) => `caltracker.formQueue.${userId}`;

export type FormQueue = {
  load(): Promise<FormOp[]>;
  items(): FormOp[];
  answer(formId: string, questionId: string, value: FormAnswer): Promise<void>;
  progress(formId: string, progress: number): Promise<void>;
  submit(formId: string): Promise<void>;
  /** Sends what is waiting, oldest first. Stops at the first missing signal and schedules a retry. */
  flush(): Promise<void>;
  /** True after the last try failed for lack of signal, until a send succeeds. */
  offline(): boolean;
  stop(): void;
};

export type FormQueueDeps = {
  storage: KeyValueStorage;
  userId: string;
  /** Sends one operation; resolves once the server has it. Throws FormRefusedError on a refusal, anything else = no signal. */
  send: (op: FormOp) => Promise<void>;
  onChange?: (items: FormOp[], offline: boolean) => void;
  onSent?: (op: FormOp) => void;
  onRefused?: (op: FormOp, code: string) => void;
  schedule?: (fn: () => void, ms: number) => () => void;
  newId?: () => string;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function isOp(e: unknown): e is FormOp {
  if (!isObj(e) || typeof e.opId !== 'string' || typeof e.formId !== 'string') return false;
  if (e.kind === 'answer') return typeof e.questionId === 'string' && isObj(e.value);
  if (e.kind === 'progress') return typeof e.progress === 'number';
  return e.kind === 'submit';
}

export function parseFormQueue(raw: string | null): FormOp[] {
  if (raw === null) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter(isOp) : [];
  } catch {
    return [];
  }
}

/** The answers still waiting for one form, newest per question (shown on top of the server's). */
export function pendingAnswers(items: readonly FormOp[], formId: string): Record<string, FormAnswer> {
  const out: Record<string, FormAnswer> = {};
  for (const op of items) if (op.formId === formId && op.kind === 'answer') out[op.questionId] = op.value;
  return out;
}

/** What the queue holds for one form: any answer, the newest progress, whether it is being sent. */
export function pendingForm(items: readonly FormOp[], formId: string): { answered: boolean; progress: number; submitted: boolean } | null {
  const mine = items.filter((o) => o.formId === formId);
  if (mine.length === 0) return null;
  let progress = 0;
  for (const o of mine) if (o.kind === 'progress') progress = Math.max(progress, o.progress);
  return { answered: mine.some((o) => o.kind === 'answer'), progress, submitted: mine.some((o) => o.kind === 'submit') };
}

/** The "Saved" corner: everything on the server, still sending, or waiting for signal. */
export type SaveState = 'saved' | 'saving' | 'offline';

export function saveState(items: readonly FormOp[], formId: string, offline: boolean): SaveState {
  if (!items.some((o) => o.formId === formId)) return 'saved';
  return offline ? 'offline' : 'saving';
}

let counter = 0;
const defaultId = () => `${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function createFormQueue(deps: FormQueueDeps): FormQueue {
  const { storage, send } = deps;
  const key = formQueueKey(deps.userId);
  const newId = deps.newId ?? defaultId;
  const schedule =
    deps.schedule ??
    ((fn, ms) => {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    });
  let list: FormOp[] = [];
  let loaded = false;
  let stopped = false;
  let running: Promise<void> | null = null;
  let again = false;
  let failures = 0;
  let isOffline = false;
  let cancelTimer: (() => void) | null = null;
  // The operation being sent right now: a newer tap never replaces it (it may already be on the server).
  let inFlight: string | null = null;
  // Writes to storage one after another, so an older list never lands after a newer one.
  let writing: Promise<void> = Promise.resolve();

  function persist(next: FormOp[]): Promise<void> {
    list = next;
    deps.onChange?.(list, isOffline);
    const snapshot = JSON.stringify(list);
    writing = writing.then(() => storage.setItem(key, snapshot)).catch(() => undefined);
    return writing;
  }

  async function load(): Promise<FormOp[]> {
    if (loaded) return list;
    const stored = parseFormQueue(await storage.getItem(key).catch(() => null));
    if (!loaded) {
      // Anything queued before the load finished goes after what was stored.
      list = [...stored, ...list.filter((o) => !stored.some((s) => s.opId === o.opId))];
      loaded = true;
    }
    deps.onChange?.(list, isOffline);
    return list;
  }

  function armRetry() {
    cancelTimer?.();
    const ms = RETRY_BACKOFF_MS[Math.min(failures, RETRY_BACKOFF_MS.length - 1)];
    failures += 1;
    cancelTimer = schedule(() => {
      cancelTimer = null;
      void flush();
    }, ms);
  }

  async function run(): Promise<void> {
    if (!loaded) await load();
    for (;;) {
      if (stopped) return;
      const next = list[0];
      if (!next) {
        failures = 0;
        return;
      }
      inFlight = next.opId;
      try {
        await send(next);
      } catch (e) {
        inFlight = null;
        if (stopped) return;
        if (e instanceof FormRefusedError) {
          await persist(list.filter((o) => o.opId !== next.opId));
          deps.onRefused?.(next, e.code);
          continue;
        }
        isOffline = true;
        deps.onChange?.(list, isOffline);
        armRetry();
        return;
      }
      inFlight = null;
      if (stopped) return;
      failures = 0;
      isOffline = false;
      cancelTimer?.();
      cancelTimer = null;
      await persist(list.filter((o) => o.opId !== next.opId));
      deps.onSent?.(next);
    }
  }

  function flush(): Promise<void> {
    if (stopped) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await run();
        } while (again && !stopped);
      } finally {
        running = null;
      }
    })();
    return running;
  }

  /** Adds `op`, first dropping the waiting (not in flight) operations it makes pointless. */
  async function add(op: FormOp, replaces: (o: FormOp) => boolean): Promise<void> {
    if (!loaded) await load();
    // Nothing more for a form once its send is queued: it is locked from here on.
    if (list.some((o) => o.formId === op.formId && o.kind === 'submit')) return;
    await persist([...list.filter((o) => o.opId === inFlight || !replaces(o)), op]);
    void flush();
  }

  return {
    load,
    items: () => list,
    answer: (formId, questionId, value) =>
      add({ opId: newId(), formId, kind: 'answer', questionId, value }, (o) => o.formId === formId && o.kind === 'answer' && o.questionId === questionId),
    progress: (formId, progress) =>
      add({ opId: newId(), formId, kind: 'progress', progress }, (o) => o.formId === formId && o.kind === 'progress'),
    submit: (formId) => add({ opId: newId(), formId, kind: 'submit' }, () => false),
    flush,
    offline: () => isOffline,
    stop() {
      stopped = true;
      cancelTimer?.();
      cancelTimer = null;
    },
  };
}
