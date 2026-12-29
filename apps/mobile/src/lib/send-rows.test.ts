import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The exact rows the meal and group message queues insert. Neither names its writer.
type Reply = { error: null; status: number; data: unknown };
type Call = { table: string; op: string; row?: Record<string, unknown> };
const calls: Call[] = [];

vi.mock('./supabase', () => {
  const chain = (table: string): Record<string, unknown> => {
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'single']) b[m] = () => b;
    for (const op of ['insert', 'update', 'delete']) b[op] = (row?: Record<string, unknown>) => (calls.push(row ? { table, op, row } : { table, op }), b);
    b.then = (ok: (r: Reply) => unknown, bad: (e: unknown) => unknown) => Promise.resolve({ error: null, status: 200, data: { id: 'row' } }).then(ok, bad);
    return b;
  };
  return {
    supabase: {
      auth: { onAuthStateChange: () => undefined, getSession: () => Promise.resolve({ data: { session: { user: { id: 'me' } } } }) },
      from: (table: string) => chain(table),
      storage: { from: () => ({ upload: () => Promise.resolve({ error: null }), remove: () => Promise.resolve({}) }) },
    },
  };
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
import type { OutboxSendError as Err } from './outbox';

// Imported after the mocks (a static import of these pulls in the real native modules in this setup).
let lib: {
  sendFoodOp: typeof import('./food-api').sendFoodOp;
  sendGroupEntry: typeof import('./groups-api').sendGroupEntry;
  sendAsOutbox: typeof import('./send-as').sendAsOutbox;
  noteSession: typeof import('./me').noteSession;
  OutboxSendError: typeof Err;
};
beforeAll(async () => {
  lib = {
    sendFoodOp: (await import('./food-api')).sendFoodOp,
    sendGroupEntry: (await import('./groups-api')).sendGroupEntry,
    sendAsOutbox: (await import('./send-as')).sendAsOutbox,
    noteSession: (await import('./me')).noteSession,
    OutboxSendError: (await import('./outbox')).OutboxSendError,
  };
});

type Session = Parameters<typeof import('./me').noteSession>[0];
const signedIn = (id: string) => lib.noteSession({ user: { id } } as unknown as Session);

async function kind(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'sent';
  } catch (e) {
    return e instanceof lib.OutboxSendError ? `${e.kind}:${e.message}` : 'other';
  }
}

const save = {
  opId: 'o', createdAt: '2026-12-26T12:00:00.000Z', state: 'sending', kind: 'save', localPhoto: null, dropPaths: [],
  meal: { id: 'm', workspaceId: 'ws', eatenAt: '2026-12-26T12:00:00.000Z', eatenOn: '2026-12-26', name: 'Lunch', note: '', macros: { calories: 1, protein: null, carbs: null, fat: null }, photo: null, coachMealId: null },
} as unknown as FoodOp;
const groupEntry = { id: 'e', conversationId: 'g', body: 'hi', photos: [], clientMsgId: 'm1' } as unknown as Parameters<typeof import('./groups-api').sendGroupEntry>[0];

const inserts = (table: string) => calls.filter((c) => c.table === table && c.op === 'insert').map((c) => c.row);
beforeEach(() => {
  calls.length = 0;
  signedIn('me');
});

describe('the rows the phone queues insert', () => {
  it('a meal carries no client_id (the database fills it in)', async () => {
    expect(await kind(lib.sendAsOutbox('me', lib.sendFoodOp)(save))).toBe('sent');
    expect(inserts('meals')).toHaveLength(1);
    expect(inserts('meals')[0]).toMatchObject({ id: 'm', workspace_id: 'ws' });
    expect(inserts('meals')[0]).not.toHaveProperty('client_id');
  });

  it('a group message carries no sender_id (the database fills it in)', async () => {
    const send = lib.sendAsOutbox('me', (entry: typeof groupEntry, here) => lib.sendGroupEntry(entry, 'ws', 'me', here));
    expect(await kind(send(groupEntry))).toBe('sent');
    expect(inserts('group_messages')).toEqual([{ group_id: 'g', body: 'hi', image_paths: [], client_msg_id: 'm1' }]);
  });
});
