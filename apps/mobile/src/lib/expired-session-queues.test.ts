import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The whole trip of a lost sign-in, for each of the four things a client can write with no signal (production, 24 Dec
 * 2026: a phone kept sending while signed out). The phone could not refresh its sign-in, so the server answers 401 and
 * there is no session. What the person wrote must (1) stay waiting, not be dropped and not be marked failed, (2) still
 * be there after the app is closed and opened again, and (3) send by itself once they have signed in.
 * The real queues and the real send functions run here; only the server and the phone's storage are stand-ins.
 */
type Reply = { error: { code?: string; message: string } | null; status: number; data?: unknown };
const server: { signedIn: boolean; calls: number; /** What a read answers; left out: one row. */ data?: unknown } = { signedIn: true, calls: 0 };
const sessionBox: { current: { user: { id: string } } | null } = { current: { user: { id: 'me' } } };
const answer = (): Reply => {
  server.calls += 1;
  return server.signedIn ? { error: null, status: 200, data: 'data' in server ? server.data : [{ id: 'row' }] } : { error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 };
};

vi.mock('./supabase', () => {
  const chain = (): Record<string, unknown> => {
    const b: Record<string, unknown> = {};
    for (const m of ['insert', 'upsert', 'update', 'delete', 'select', 'eq', 'neq', 'is', 'limit', 'single', 'maybeSingle']) b[m] = () => b;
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
  sendAsOutbox: typeof import('./send-as').sendAsOutbox;
  sendAsForm: typeof import('./send-as').sendAsForm;
  tidyNow: typeof import('./food-send').tidyNow;
  noteSession: typeof import('./me').noteSession;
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
    sendAsOutbox: (await import('./send-as')).sendAsOutbox,
    sendAsForm: (await import('./send-as')).sendAsForm,
    tidyNow: (await import('./food-send')).tidyNow,
    noteSession: (await import('./me')).noteSession,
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

/** `as`: the queue's send as the app wires it (use-forms, use-messages, use-groups, use-food): only while `me` is signed in. */
const queues: [string, (storage: Storage, sent: string[], as?: boolean) => App][] = [
  [
    'a form answer',
    (storage, sent, as = false) => {
      const refused: string[] = [];
      const q = lib.createFormQueue({ storage, userId: 'me', send: as ? lib.sendAsForm('me', lib.sendFormOp) : lib.sendFormOp, schedule: noTimer, onSent: (op) => sent.push(op.opId), onRefused: (op) => refused.push(op.opId) });
      return { write: () => q.answer('f1', 'q1', { n: 7 }), load: () => q.load(), flush: () => q.flush(), waiting: () => q.items().length, stuck: () => refused.length, stop: () => q.stop() };
    },
  ],
  [
    'a message to the coach',
    (storage, sent, as = false) => {
      const send = (e: OutboxEntry) => lib.sendEntry(e, 'ws').then(() => undefined);
      const q = lib.createOutbox({ storage, userId: 'me', send: as ? lib.sendAsOutbox('me', send) : send, schedule: noTimer, onSent: (e) => sent.push(e.clientMsgId) });
      return { write: () => q.enqueue(message()), load: () => q.load(), flush: () => q.flush(), waiting: () => q.items().filter((e) => e.state === 'sending').length, stuck: () => q.items().filter((e) => e.state === 'failed').length, stop: () => q.stop() };
    },
  ],
  [
    'a group message',
    (storage, sent, as = false) => {
      const send = (e: OutboxEntry) => lib.sendGroupEntry(e, 'ws', 'me').then(() => undefined);
      const q = lib.createOutbox({ storage, userId: 'me.groups', send: as ? lib.sendAsOutbox('me', send) : send, schedule: noTimer, onSent: (e) => sent.push(e.clientMsgId) });
      return { write: () => q.enqueue(message()), load: () => q.load(), flush: () => q.flush(), waiting: () => q.items().filter((e) => e.state === 'sending').length, stuck: () => q.items().filter((e) => e.state === 'failed').length, stop: () => q.stop() };
    },
  ],
  [
    'a meal',
    (storage, sent, as = false) => {
      const q = lib.createFoodQueue({ storage, userId: 'me', workspaceId: 'ws', send: as ? lib.sendAsOutbox('me', lib.sendFoodOp) : lib.sendFoodOp, schedule: noTimer, onSent: (op) => sent.push(op.opId) });
      return { write: () => q.enqueue(meal()), load: () => q.load(), flush: () => q.flush(), waiting: () => q.items().filter((o) => o.state === 'sending').length, stuck: () => q.items().filter((o) => o.state === 'failed').length, stop: () => q.stop() };
    },
  ],
];

beforeEach(() => {
  server.signedIn = true;
  server.calls = 0;
  delete server.data;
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

// After the block above: these tell me.ts who is signed in, and it keeps that for the rest of the file.
describe.each(queues)('someone else signs in on this phone while it waits (a password reset link): %s', (_name, open) => {
  const user = (id: string) => ({ user: { id } }) as unknown as Parameters<typeof lib.noteSession>[0];

  it('is never sent as the other person; it stays, and sends once its own writer is signed in again', async () => {
    const storage = phoneStorage();
    const sent: string[] = [];
    lib.noteSession(user('me'));
    const q = open(storage, sent, true);
    await q.load();

    // Their sign-in is lost while the item is written; nobody is signed in: nothing leaves the phone.
    lib.noteSession(null);
    await q.write();
    await q.flush();
    expect([q.waiting(), q.stuck(), sent.length, server.calls]).toEqual([1, 0, 0, 0]);

    // Someone else signs in before this queue is stopped. The server would now accept the item, as the wrong person.
    lib.noteSession(user('someone-else'));
    sessionBox.current = { user: { id: 'someone-else' } };
    await q.flush();
    expect([q.waiting(), q.stuck(), sent.length, server.calls]).toEqual([1, 0, 0, 0]);

    // The writer signs in again: it goes out, once.
    lib.noteSession(user('me'));
    sessionBox.current = { user: { id: 'me' } };
    await q.flush();
    expect([q.waiting(), q.stuck(), sent.length]).toEqual([0, 0, 1]);
    expect(server.calls).toBeGreaterThan(0);
    q.stop();
  });
});

// After Undo an emptied meal is tidied away straight away, not through the queue (it must not wait behind a photo that
// is still uploading). That first try has to follow the same rule as the queue.
describe('the tidy after Undo, sent straight away', () => {
  const user = (id: string) => ({ user: { id } }) as unknown as Parameters<typeof lib.noteSession>[0];
  const tidy = (): FoodOp => ({ opId: 'op-tidy', createdAt: '2026-12-25T10:00:00Z', state: 'sending', kind: 'tidy', mealId: 'meal-1', dropPaths: [] });
  const now = (kept: FoodOp[]) => lib.tidyNow({ send: lib.sendAsOutbox('me', lib.sendFoodOp), enqueue: (op) => Promise.resolve(void kept.push(op)) }, tidy());

  it('is never sent as someone else who signed in on this phone: it is kept for the queue instead', async () => {
    const kept: FoodOp[] = [];
    lib.noteSession(user('someone-else'));
    sessionBox.current = { user: { id: 'someone-else' } };
    await now(kept);
    expect(server.calls).toBe(0);
    expect(kept.map((o) => o.opId)).toEqual(['op-tidy']);
  });

  it('goes straight to the server while its own writer is signed in, and is not kept', async () => {
    const kept: FoodOp[] = [];
    lib.noteSession(user('me'));
    server.data = { updated_at: '2026-12-25T09:59:00Z', meal_items: [] }; // the emptied meal, as the server reads it
    await now(kept);
    expect(server.calls).toBeGreaterThan(0);
    expect(kept).toEqual([]);
  });

  it('is wired that way in use-food.tsx', () => {
    expect(readFileSync(new URL('./use-food.tsx', import.meta.url), 'utf8')).toContain('tidyNow({ send: sendAsOutbox(me, sendFoodOp), enqueue:');
  });
});

describe('the four queues are wired that way', () => {
  it.each([
    ['use-forms.tsx', 'send: sendAsForm(userId, sendFormOp),'],
    ['use-messages.tsx', 'send: sendAsOutbox(me, async (entry) => {'],
    ['use-groups.tsx', 'send: sendAsOutbox(me, async (entry) => {'],
    ['use-food.tsx', 'send: sendAsOutbox(me, sendFoodOp),'],
  ])('%s', (file, wiring) => {
    expect(readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')).toContain(wiring);
  });
});
