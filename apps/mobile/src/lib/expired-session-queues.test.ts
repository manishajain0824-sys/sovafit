import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The whole trip of a lost sign-in, for each of the four things a client can write with no signal (production, 24 Dec
 * 2026: a phone kept sending while signed out). The phone could not refresh its sign-in, so the server answers 401 and
 * there is no session. What the person wrote must (1) stay waiting, not be dropped and not be marked failed, (2) still
 * be there after the app is closed and opened again, and (3) send by itself once they have signed in.
 * The real queues and the real send functions run here; only the server and the phone's storage are stand-ins.
 */
type Reply = { error: { code?: string; message: string } | null; status: number; data?: unknown };
const server: { signedIn: boolean; calls: number } = { signedIn: true, calls: 0 };
const sessionBox: { current: { user: { id: string } } | null } = { current: { user: { id: 'me' } } };
const answer = (): Reply => {
  server.calls += 1;
  return server.signedIn ? { error: null, status: 200, data: [{ id: 'row' }] } : { error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 };
};

vi.mock('./supabase', () => {
  const chain = (): Record<string, unknown> => {
    const b: Record<string, unknown> = {};
    for (const m of ['insert', 'upsert', 'update', 'delete', 'select', 'eq', 'neq', 'single', 'maybeSingle']) b[m] = () => b;
    b.then = (ok: (r: Reply) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(answer()).then(ok, bad);
    return b;
  };
  return { supabase: { auth: { onAuthStateChange: () => undefined, getSession: () => Promise.resolve({ data: { session: sessionBox.current } }) }, from: () => chain(), storage: { from: () => ({ upload: () => Promise.resolve(answer()), remove: () => Promise.resolve({}) }) } } };
});
vi.mock('./access', () => ({ isPausedRefusal: () => false, reportPausedRefusal: () => undefined }));
vi.mock('./access-check', () => ({ confirmPaused: () => Promise.resolve(false) }));
vi.mock('./error-reporting', () => ({ reportError: vi.fn() }));
vi.mock('./realtime', () => ({ subscribeChanges: () => undefined }));
vi.mock('./outbox-files', () => ({ photoUri: (u: string) => u }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('./coach-meals-api', () => ({ fetchCoachMeals: () => Promise.resolve([]) }));
vi.mock('./device-cache-keys', () => ({ foodCachePrefix: 'food.' }));

import type { FoodOp } from './food-queue';
import type { OutboxEntry } from './outbox';

// Imported after the mocks (a static import of these pulls in the real native modules in this setup).
let lib: {
  createOutbox: typeof import('./outbox').createOutbox;
  createFoodQueue: typeof import('./food-queue').createFoodQueue;
  createFormQueue: typeof import('./form-queue').createFormQueue;
  sendEntry: typeof import('./messages-api').sendEntry;
  sendGroupEntry: typeof import('./groups-api').sendGroupEntry;
  sendFoodOp: typeof import('./food-api').sendFoodOp;
  sendFormOp: typeof import('./forms-api').sendFormOp;
};
beforeAll(async () => {
  lib = {
    createOutbox: (await import('./outbox')).createOutbox,
    createFoodQueue: (await import('./food-queue')).createFoodQueue,
    createFormQueue: (await import('./form-queue')).createFormQueue,
    sendEntry: (await import('./messages-api')).sendEntry,
    sendGroupEntry: (await import('./groups-api')).sendGroupEntry,
    sendFoodOp: (await import('./food-api')).sendFoodOp,
    sendFormOp: (await import('./forms-api')).sendFormOp,
  };
});

/** The phone's storage: it outlives the app being closed. */
function phoneStorage() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (k: string) => Promise.resolve(kept.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void kept.set(k, v)),
    removeItem: (k: string) => Promise.resolve(void kept.delete(k)),
  };
}
type Storage = ReturnType<typeof phoneStorage>;
/** One opening of the app: a fresh queue over the same storage. `waiting` = still to send; `stuck` = needs a tap or was dropped. */
type App = { write: () => Promise<void>; load: () => Promise<unknown>; flush: () => Promise<void>; waiting: () => number; stuck: () => number; stop: () => void };
const noTimer = () => () => undefined;

const message = (): OutboxEntry => ({ clientMsgId: 'm1', conversationId: 'c', body: 'hi coach', createdAt: '2026-12-24T12:00:00.000Z', photos: [], state: 'sending' });
const meal = (): FoodOp =>
  ({
    opId: 'o1', createdAt: '2026-12-24T12:00:00.000Z', state: 'sending', kind: 'save', localPhoto: null, dropPaths: [],
    meal: { id: 'meal1', workspaceId: 'ws', eatenAt: '2026-12-24T12:00:00.000Z', eatenOn: '2026-12-24', name: 'Lunch', note: '', macros: { calories: 1, protein: null, carbs: null, fat: null }, photo: null, coachMealId: null },
  }) as unknown as FoodOp;

const queues: [string, (storage: Storage, sent: string[]) => App][] = [
  [
    'a form answer',
    (storage, sent) => {
      const refused: string[] = [];
      const q = lib.createFormQueue({ storage, userId: 'me', send: lib.sendFormOp, schedule: noTimer, onSent: (op) => sent.push(op.opId), onRefused: (op) => refused.push(op.opId) });
      return { write: () => q.answer('f1', 'q1', { n: 7 }), load: () => q.load(), flush: () => q.flush(), waiting: () => q.items().length, stuck: () => refused.length, stop: () => q.stop() };
    },
  ],
  [
    'a message to the coach',
    (storage, sent) => {
      const q = lib.createOutbox({ storage, userId: 'me', send: (e) => lib.sendEntry(e, 'ws').then(() => undefined), schedule: noTimer, onSent: (e) => sent.push(e.clientMsgId) });
      return { write: () => q.enqueue(message()), load: () => q.load(), flush: () => q.flush(), waiting: () => q.items().filter((e) => e.state === 'sending').length, stuck: () => q.items().filter((e) => e.state === 'failed').length, stop: () => q.stop() };
    },
  ],
  [
    'a group message',
    (storage, sent) => {
      const q = lib.createOutbox({ storage, userId: 'me', send: (e) => lib.sendGroupEntry(e, 'ws', 'me').then(() => undefined), schedule: noTimer, onSent: (e) => sent.push(e.clientMsgId) });
      return { write: () => q.enqueue(message()), load: () => q.load(), flush: () => q.flush(), waiting: () => q.items().filter((e) => e.state === 'sending').length, stuck: () => q.items().filter((e) => e.state === 'failed').length, stop: () => q.stop() };
    },
  ],
  [
    'a meal',
    (storage, sent) => {
      const q = lib.createFoodQueue({ storage, userId: 'me', workspaceId: 'ws', send: lib.sendFoodOp, schedule: noTimer, onSent: (op) => sent.push(op.opId) });
      return { write: () => q.enqueue(meal()), load: () => q.load(), flush: () => q.flush(), waiting: () => q.items().filter((o) => o.state === 'sending').length, stuck: () => q.items().filter((o) => o.state === 'failed').length, stop: () => q.stop() };
    },
  ],
];

beforeEach(() => {
  server.signedIn = true;
  server.calls = 0;
  sessionBox.current = { user: { id: 'me' } };
});

describe.each(queues)('the sign-in could not be refreshed: %s', (_name, open) => {
  it('waits, is still there after the app is opened again, and sends after signing in', async () => {
    const storage = phoneStorage();
    const sent: string[] = [];

    // The refresh failed: no session on the phone, and the server answers 401.
    server.signedIn = false;
    sessionBox.current = null;
    const first = open(storage, sent);
    await first.load();
    await first.write();
    await first.flush();
    expect([first.waiting(), first.stuck(), sent.length]).toEqual([1, 0, 0]);
    first.stop();

    // The app is closed and opened again, still signed out: a new queue reads the phone's storage.
    expect([...storage.kept.values()].join('')).not.toBe('');
    const second = open(storage, sent);
    await second.load();
    expect(second.waiting()).toBe(1);
    await second.flush();
    expect([second.waiting(), second.stuck(), sent.length]).toEqual([1, 0, 0]);

    // They sign in: the next try sends it, with no tap on Retry.
    server.signedIn = true;
    sessionBox.current = { user: { id: 'me' } };
    const before = server.calls;
    await second.flush();
    expect([second.waiting(), second.stuck(), sent.length]).toEqual([0, 0, 1]);
    expect(server.calls).toBeGreaterThan(before);
    second.stop();

    // And nothing is left on the phone to send twice at the next opening.
    const third = open(storage, sent);
    await third.load();
    expect(third.waiting()).toBe(0);
    third.stop();
  });
});
