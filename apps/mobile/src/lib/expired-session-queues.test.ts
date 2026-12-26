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
const server: { signedIn: boolean; calls: number; /** What a read answers; left out: one row. */ data?: unknown; /** Its own answer to call number n, when it gives one. */ reply?: (n: number) => Reply | undefined } = { signedIn: true, calls: 0 };
const sessionBox: { current: { user: { id: string } } | null } = { current: { user: { id: 'me' } } };
const answer = (): Reply => {
  server.calls += 1;
  const own = server.reply?.(server.calls);
  if (own) return own;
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
  FormRefusedError: typeof import('./form-queue').FormRefusedError;
  sendAsOutbox: typeof import('./send-as').sendAsOutbox;
  sendAsForm: typeof import('./send-as').sendAsForm;
  tidyNow: typeof import('./food-send').tidyNow;
  sendFoodOpWith: typeof import('./food-send').sendFoodOpWith;
  noteSession: typeof import('./me').noteSession;
  OutboxSendError: typeof import('./outbox').OutboxSendError;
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
    FormRefusedError: (await import('./form-queue')).FormRefusedError,
    sendAsOutbox: (await import('./send-as')).sendAsOutbox,
    sendAsForm: (await import('./send-as')).sendAsForm,
    tidyNow: (await import('./food-send')).tidyNow,
    sendFoodOpWith: (await import('./food-send')).sendFoodOpWith,
    noteSession: (await import('./me')).noteSession,
    OutboxSendError: (await import('./outbox')).OutboxSendError,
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
  delete server.reply;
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
    ['use-messages.tsx', 'send: sendAsOutbox(me, async (entry, writerHere) => {'],
    ['use-messages.tsx', 'await sendEntry(entry, workspaceId, writerHere);'],
    ['use-groups.tsx', 'send: sendAsOutbox(me, async (entry, writerHere) => {'],
    ['use-groups.tsx', 'await sendGroupEntry(entry, workspaceId, me, writerHere);'],
    ['use-food.tsx', 'send: sendAsOutbox(me, sendFoodOp),'],
  ])('%s', (file, wiring) => {
    expect(readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')).toContain(wiring);
  });
});

// The writer can change while a send is already running (a photo upload takes seconds): the answer to a request made
// as someone else must never fail the writer's item, and no save may be made as the other person.
describe('the writer is swapped while a send is running', () => {
  const user = (id: string) => ({ user: { id } }) as unknown as Parameters<typeof lib.noteSession>[0];
  const photoMeal = (): FoodOp => {
    const m = meal() as FoodOp & { kind: 'save' };
    return { ...m, localPhoto: { id: 'p', fullUri: 'p.webp', thumbUri: 'p-t.webp', ext: 'webp' }, meal: { ...m.meal, photo: { path: 'ws/me/p.webp', thumbPath: 'ws/me/p-t.webp', width: 1, height: 1 } } };
  };
  const backend = (calls: string[], onUpload: () => void) => ({
    deleteMeal: () => Promise.resolve(null),
    deleteMealIfEmpty: () => Promise.resolve(null),
    insertMeal: () => (calls.push('insert'), Promise.resolve(null)),
    updateMeal: () => (calls.push('update'), Promise.resolve({ error: null, rows: 1 })),
    upload: () => (onUpload(), Promise.resolve()),
    removeQuietly: () => Promise.resolve(),
  });

  it('a meal whose photo is uploading is not saved as the other person; it stays sending and goes once, when the writer is back', async () => {
    const calls: string[] = [];
    const sent: string[] = [];
    lib.noteSession(user('me'));
    let swap = true;
    const db = backend(calls, () => {
      if (swap) lib.noteSession(user('someone-else'));
    });
    const q = lib.createFoodQueue({ storage: phoneStorage(), userId: 'me', workspaceId: 'ws', send: lib.sendAsOutbox('me', (op, here) => lib.sendFoodOpWith(db, op, here)), schedule: noTimer, onSent: (op) => sent.push(op.opId) });
    await q.load();
    await q.enqueue(photoMeal());
    await q.flush();
    expect(calls).toEqual([]);
    expect([q.items().filter((o) => o.state === 'sending').length, q.items().filter((o) => o.state === 'failed').length, sent.length]).toEqual([1, 0, 0]);

    swap = false;
    lib.noteSession(user('me'));
    await q.flush();
    expect(calls).toEqual(['insert']);
    expect([q.items().length, sent]).toEqual([0, ['o1']]);
    q.stop();
  });

  it.each([['refused'], ['photo']] as const)('a "%s" failure that arrives after the swap is a wait, for a queue and for a form', async (kind) => {
    lib.noteSession(user('me'));
    const failing = () => {
      lib.noteSession(user('someone-else'));
      return Promise.reject(new lib.OutboxSendError(kind, 'refused as the other person'));
    };
    const e1 = await lib.sendAsOutbox('me', failing)('x').catch((e: unknown) => e);
    expect(e1).toBeInstanceOf(lib.OutboxSendError);
    expect((e1 as { kind: string }).kind).toBe('network');
    lib.noteSession(user('me'));
    const e2 = await lib.sendAsForm('me', failing)('x').catch((e: unknown) => e);
    expect((e2 as Error).message).toBe('Waiting for its writer to be signed in.');
    expect(e2).not.toBeInstanceOf(lib.OutboxSendError);
    lib.noteSession(user('me'));
    const e3 = await lib.sendAsForm('me', () => (lib.noteSession(user('someone-else')), Promise.reject(new Error('boom'))))('x').catch((e: unknown) => e);
    expect((e3 as Error).message).toBe('Waiting for its writer to be signed in.');
  });

  it('a real refusal with the writer still signed in fails exactly as before, and a sent item is returned as is', async () => {
    lib.noteSession(user('me'));
    const refusal = new lib.OutboxSendError('refused', 'no');
    await expect(lib.sendAsOutbox('me', () => Promise.reject(refusal))('x')).rejects.toBe(refusal);
    const boom = new Error('boom');
    await expect(lib.sendAsForm('me', () => Promise.reject(boom))('x')).rejects.toBe(boom);
    await expect(lib.sendAsOutbox('me', () => Promise.resolve(7))('x')).resolves.toBe(7);
    const net = new lib.OutboxSendError('network', 'offline');
    await expect(lib.sendAsOutbox('me', () => (lib.noteSession(user('someone-else')), Promise.reject(net)))('x')).rejects.toBe(net);
  });

  it("an item waiting for its writer never holds back the sends of the person signed in now (each queue is its own user's)", async () => {
    const storage = phoneStorage();
    const sentA: string[] = [];
    const sentB: string[] = [];
    lib.noteSession(user('a'));
    const qa = lib.createFoodQueue({ storage, userId: 'a', workspaceId: 'ws', send: lib.sendAsOutbox('a', lib.sendFoodOp), schedule: noTimer, onSent: (op) => sentA.push(op.opId) });
    await qa.load();
    await qa.enqueue(meal());
    // A is replaced by B on this phone; A's provider is still alive and keeps its item waiting.
    lib.noteSession(user('b'));
    sessionBox.current = { user: { id: 'b' } };
    const qb = lib.createFoodQueue({ storage, userId: 'b', workspaceId: 'ws', send: lib.sendAsOutbox('b', lib.sendFoodOp), schedule: noTimer, onSent: (op) => sentB.push(op.opId) });
    await qb.load();
    await qa.flush();
    expect([qa.items().length, sentA.length]).toEqual([1, 0]);
    await qb.enqueue({ ...meal(), opId: 'b1' });
    await qb.flush();
    expect([sentB, qb.items().length]).toEqual([['b1'], 0]);
    expect(sentA.length).toBe(0);
    qa.stop();
    qb.stop();
  });
});

// Review follow-ups (#906, 26 Dec). Some requests "succeed" when they go out as someone else: the database lets the
// other person change nothing and reports no error (a delete or an update of a row that is not theirs). So a success is
// only believed while the writer is still the one signed in; otherwise the item stays and is sent again as its writer.
describe('a success that arrives after the writer was swapped is not believed', () => {
  const user = (id: string) => ({ user: { id } }) as unknown as Parameters<typeof lib.noteSession>[0];
  const swapTo = (id: string) => {
    lib.noteSession(user(id));
    sessionBox.current = { user: { id } };
  };

  it("a meal's delete answered to the other person (nothing deleted, no error) stays queued and goes again as its writer", async () => {
    const calls: string[] = [];
    const sent: string[] = [];
    swapTo('me');
    let swap = true;
    const db = {
      deleteMeal: () => {
        calls.push('delete');
        if (swap) swapTo('someone-else');
        return Promise.resolve(null);
      },
      deleteMealIfEmpty: () => Promise.resolve(null),
      insertMeal: () => Promise.resolve(null),
      updateMeal: () => Promise.resolve({ error: null, rows: 1 }),
      upload: () => Promise.resolve(),
      removeQuietly: () => (calls.push('remove'), Promise.resolve()),
    };
    const q = lib.createFoodQueue({ storage: phoneStorage(), userId: 'me', workspaceId: 'ws', send: lib.sendAsOutbox('me', (op, here) => lib.sendFoodOpWith(db, op, here)), schedule: noTimer, onSent: (op) => sent.push(op.opId) });
    await q.load();
    await q.enqueue({ opId: 'd1', createdAt: '2026-12-26T10:00:00Z', state: 'sending', kind: 'delete', mealId: 'meal1', dropPaths: ['ws/me/p.webp'] });
    await q.flush();
    expect([q.items().filter((o) => o.state === 'sending').length, q.items().filter((o) => o.state === 'failed').length, sent.length]).toEqual([1, 0, 0]);

    swap = false;
    swapTo('me');
    await q.flush();
    expect(calls.filter((c) => c === 'delete').length).toBe(2);
    expect([q.items().length, sent]).toEqual([0, ['d1']]);
    q.stop();
  });

  it("a form's progress answered to the other person (nothing changed, no error) stays queued and goes again as its writer", async () => {
    const storage = phoneStorage();
    const sent: string[] = [];
    const refused: string[] = [];
    swapTo('me');
    // The real send: the server answers 200 to an update that changed no row, and by then someone else is signed in.
    server.reply = () => (swapTo('someone-else'), { error: null, status: 200, data: [] });
    const q = lib.createFormQueue({ storage, userId: 'me', send: lib.sendAsForm('me', lib.sendFormOp), schedule: noTimer, onSent: (op) => sent.push(op.opId), onRefused: (op) => refused.push(op.opId) });
    await q.load();
    await q.answer('f1', 'q1', { n: 7 });
    await q.flush();
    expect(server.calls).toBeGreaterThan(0);
    expect([q.items().length > 0, sent.length, refused.length]).toEqual([true, 0, 0]);

    delete server.reply;
    swapTo('me');
    await q.flush();
    expect([q.items().length, refused.length]).toEqual([0, 0]);
    expect(sent.length).toBeGreaterThan(0);
    q.stop();
  });

  it('a send that finished while its writer is still signed in is believed as before, with what it returned', async () => {
    swapTo('me');
    await expect(lib.sendAsOutbox('me', () => Promise.resolve(7))('x')).resolves.toBe(7);
    await expect(lib.sendAsForm('me', () => Promise.resolve('ok'))('x')).resolves.toBe('ok');
    const late = await lib.sendAsOutbox('me', () => (swapTo('someone-else'), Promise.resolve(7)))('x').catch((e: unknown) => e);
    expect(late).toBeInstanceOf(lib.OutboxSendError);
    expect((late as { kind: string }).kind).toBe('network');
  });
});

describe('review follow-ups (#906): the two missing tests', () => {
  const user = (id: string) => ({ user: { id } }) as unknown as Parameters<typeof lib.noteSession>[0];

  it("the app's own sendFoodOp hands the writer check on: an edit that changed nothing as someone else waits, it is not \"gone\"", async () => {
    // The real send over the stand-in server: the insert finds the meal (23505), the update changes no row.
    const edit = () => {
      server.calls = 0;
      server.reply = (n) => (n === 1 ? { error: { code: '23505', message: 'duplicate key' }, status: 409 } : { error: null, status: 200, data: [] });
    };
    edit();
    const away = await lib.sendFoodOp(meal(), () => false).catch((e: unknown) => e);
    expect((away as { kind: string }).kind).toBe('network');
    edit();
    const here = await lib.sendFoodOp(meal(), () => true).catch((e: unknown) => e);
    expect((here as { kind: string }).kind).toBe('refused');
    // Through the queue's guard, as use-food.tsx wires it: it waits either way.
    lib.noteSession(user('me'));
    edit();
    server.reply = (n) => (n === 1 ? { error: { code: '23505', message: 'duplicate key' }, status: 409 } : (lib.noteSession(user('someone-else')), { error: null, status: 200, data: [] }));
    const guarded = await lib.sendAsOutbox('me', lib.sendFoodOp)(meal()).catch((e: unknown) => e);
    expect((guarded as { kind: string }).kind).toBe('network');
  });

  it('a real refusal of a form answer (FormRefusedError) that was answered to someone else keeps the answer; answered to its writer it is dropped as before', async () => {
    const refusal = () => ({ error: { code: '42501', message: 'new row violates row-level security policy' }, status: 403 });
    // The real sendFormOp turns this answer into a FormRefusedError.
    lib.noteSession(user('me'));
    server.reply = refusal;
    await expect(lib.sendFormOp({ opId: 'x', kind: 'progress', formId: 'f1', progress: 1 })).rejects.toBeInstanceOf(lib.FormRefusedError);

    const open = (storage: Storage, sent: string[], refused: string[]) =>
      lib.createFormQueue({ storage, userId: 'me', send: lib.sendAsForm('me', lib.sendFormOp), schedule: noTimer, onSent: (op) => sent.push(op.opId), onRefused: (op) => refused.push(op.opId) });

    // Answered to someone else: kept, not refused, and sent once the writer is back.
    const sent: string[] = [];
    const refused: string[] = [];
    server.reply = () => (lib.noteSession(user('someone-else')), refusal());
    const q = open(phoneStorage(), sent, refused);
    await q.load();
    await q.answer('f1', 'q1', { n: 7 });
    await q.flush();
    expect([q.items().length > 0, sent.length, refused.length]).toEqual([true, 0, 0]);
    delete server.reply;
    lib.noteSession(user('me'));
    await q.flush();
    expect([q.items().length, refused.length]).toEqual([0, 0]);
    expect(sent.length).toBeGreaterThan(0);
    q.stop();

    // Answered to its writer: a real refusal, dropped as before.
    const sent2: string[] = [];
    const refused2: string[] = [];
    server.reply = refusal;
    const q2 = open(phoneStorage(), sent2, refused2);
    await q2.load();
    await q2.answer('f1', 'q1', { n: 7 });
    await q2.flush();
    expect([sent2.length, refused2.length > 0]).toEqual([0, true]);
    q2.stop();
  });
});
