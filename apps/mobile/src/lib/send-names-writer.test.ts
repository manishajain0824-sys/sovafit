import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The phone names the writer of a meal (client_id) and of a group message (sender_id) when it inserts one. With
// migration 20261226100000 the database accepts only the caller's own id there, so a queued item that goes out while
// someone else is signed in is refused (42501) instead of being saved as them. That refusal is not "you are no longer
// this coach's client": the item waits for its writer.
type Reply = { error: { code?: string; message: string; hint?: string } | null; status: number; data?: unknown };
type Call = { table: string; op: string; row?: Record<string, unknown> };
const replies: Reply[] = [];
const calls: Call[] = [];

vi.mock('./supabase', () => {
  const chain = (table: string): Record<string, unknown> => {
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'single']) b[m] = () => b;
    for (const op of ['insert', 'update', 'delete']) b[op] = (row?: Record<string, unknown>) => (calls.push(row ? { table, op, row } : { table, op }), b);
    b.then = (ok: (r: Reply) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(replies.shift() ?? { error: null, status: 200, data: { id: 'row' } }).then(ok, bad);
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
  sendFoodOpWith: typeof import('./food-send').sendFoodOpWith;
  sendGroupEntry: typeof import('./groups-api').sendGroupEntry;
  sendAsOutbox: typeof import('./send-as').sendAsOutbox;
  writerNotNameable: typeof import('./writer-name').writerNotNameable;
  noteSession: typeof import('./me').noteSession;
  OutboxSendError: typeof Err;
};
beforeAll(async () => {
  lib = {
    sendFoodOp: (await import('./food-api')).sendFoodOp,
    sendFoodOpWith: (await import('./food-send')).sendFoodOpWith,
    sendGroupEntry: (await import('./groups-api')).sendGroupEntry,
    sendAsOutbox: (await import('./send-as')).sendAsOutbox,
    writerNotNameable: (await import('./writer-name')).writerNotNameable,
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

/** What the database answers a caller who names someone else (the row-level rule). */
const wrongWriter: Reply = { error: { code: '42501', message: 'new row violates row-level security policy for table "meals"' }, status: 403 };
/** What a database from before the migration answers anyone who names a writer at all (no right to set the column). */
const oldDatabase = (table: string): Reply => ({ error: { code: '42501', message: `permission denied for table ${table}` }, status: 403 });
const WAIT = 'network:Waiting for its writer to be signed in.';

const save = {
  opId: 'o', createdAt: '2026-12-26T12:00:00.000Z', state: 'sending', kind: 'save', localPhoto: null, dropPaths: [],
  meal: { id: 'm', workspaceId: 'ws', eatenAt: '2026-12-26T12:00:00.000Z', eatenOn: '2026-12-26', name: 'Lunch', note: '', macros: { calories: 1, protein: null, carbs: null, fat: null }, photo: null, coachMealId: null },
} as unknown as FoodOp;
const groupEntry = { id: 'e', conversationId: 'g', body: 'hi', photos: [], clientMsgId: 'm1' } as unknown as Parameters<typeof import('./groups-api').sendGroupEntry>[0];

const inserts = (table: string) => calls.filter((c) => c.table === table && c.op === 'insert').map((c) => c.row);
/** The writer is signed in until the insert has gone out; when its answer arrives, someone else is. */
const beforeTheInsert = (table: string) => () => inserts(table).length === 0;

beforeEach(() => {
  replies.length = 0;
  calls.length = 0;
  signedIn('me');
});

describe('a meal names its writer', () => {
  it('sends client_id = the queue\'s writer, as the app wires it (sendAsOutbox + sendFoodOp)', async () => {
    expect(await kind(lib.sendAsOutbox('me', lib.sendFoodOp)(save))).toBe('sent');
    expect(inserts('meals')).toEqual([expect.objectContaining({ id: 'm', workspace_id: 'ws', client_id: 'me' })]);
  });

  it('names nobody when no writer is given (the database fills it in, as before)', async () => {
    expect(await kind(lib.sendFoodOp(save))).toBe('sent');
    expect(inserts('meals')).toHaveLength(1);
    expect(inserts('meals')[0]).not.toHaveProperty('client_id');
  });

  it('refused because someone else is signed in: it waits for its writer, it is not "no longer this coach\'s client"', async () => {
    // The refusal arrives; by then the phone knows someone else is signed in.
    replies.push(wrongWriter);
    expect(await kind(lib.sendFoodOp(save, beforeTheInsert('meals'), 'me'))).toBe(WAIT);
    expect(inserts('meals')).toHaveLength(1);
    expect(calls.some((c) => c.op === 'update')).toBe(false);
  });

  it('the same through the queue\'s guard: the item is kept as waiting, never as refused', async () => {
    replies.push(wrongWriter);
    const guarded = lib.sendAsOutbox('me', async (op: FoodOp, here, writer) => {
      // Someone else signs in while the insert is on its way.
      const sending = lib.sendFoodOp(op, here, writer);
      signedIn('someone-else');
      return sending;
    });
    expect(await kind(guarded(save))).toBe(WAIT);
  });

  it('refused while the writer is the one signed in: that is the real "no longer this coach\'s client"', async () => {
    replies.push(wrongWriter);
    expect(await kind(lib.sendFoodOp(save, () => true, 'me'))).toBe("refused:You can't log meals with this coach any more.");
  });

  it('a database from before the migration: the meal is sent once more without the name, and saves', async () => {
    replies.push(oldDatabase('meals'));
    expect(await kind(lib.sendFoodOp(save, () => true, 'me'))).toBe('sent');
    expect(inserts('meals')).toHaveLength(2);
    expect(inserts('meals')[0]).toHaveProperty('client_id', 'me');
    expect(inserts('meals')[1]).not.toHaveProperty('client_id');
  });

  it('a database from before the migration, writer gone meanwhile: nothing is sent without the name', async () => {
    replies.push(oldDatabase('meals'));
    expect(await kind(lib.sendFoodOp(save, beforeTheInsert('meals'), 'me'))).toBe(WAIT);
    expect(inserts('meals')).toHaveLength(1);
  });

  it('a database from before the migration that then refuses the plain insert too: today\'s words', async () => {
    replies.push(oldDatabase('meals'), wrongWriter);
    expect(await kind(lib.sendFoodOp(save, () => true, 'me'))).toBe("refused:You can't log meals with this coach any more.");
    expect(inserts('meals')).toHaveLength(2);
  });

  it('a meal already there is still updated (the name changes nothing for the writer)', async () => {
    replies.push({ error: { code: '23505', message: 'duplicate key' }, status: 409 }, { error: null, status: 200, data: [{ id: 'm' }] });
    expect(await kind(lib.sendFoodOp(save, () => true, 'me'))).toBe('sent');
    const update = calls.find((c) => c.op === 'update');
    expect(update?.row).toBeDefined();
    expect(update?.row).not.toHaveProperty('client_id');
  });
});

describe('a group message names its sender', () => {
  it('sends sender_id = me', async () => {
    expect(await kind(lib.sendGroupEntry(groupEntry, 'ws', 'me'))).toBe('sent');
    expect(inserts('group_messages')).toEqual([{ group_id: 'g', body: 'hi', image_paths: [], client_msg_id: 'm1', sender_id: 'me' }]);
  });

  it('refused because someone else is signed in: it waits for its writer, it is not "can\'t post in this group"', async () => {
    replies.push(wrongWriter);
    expect(await kind(lib.sendGroupEntry(groupEntry, 'ws', 'me', beforeTheInsert('group_messages')))).toBe(WAIT);
    expect(inserts('group_messages')).toHaveLength(1);
  });

  it('the same through the queue\'s guard, as the app wires it', async () => {
    replies.push(wrongWriter);
    const guarded = lib.sendAsOutbox('me', async (entry: typeof groupEntry, here) => {
      const sending = lib.sendGroupEntry(entry, 'ws', 'me', here);
      signedIn('someone-else');
      return sending;
    });
    expect(await kind(guarded(groupEntry))).toBe(WAIT);
  });

  it('refused while the sender is the one signed in: the real "can\'t post in this group any more"', async () => {
    replies.push(wrongWriter);
    expect(await kind(lib.sendGroupEntry(groupEntry, 'ws', 'me', () => true))).toBe("refused:You can't post in this group any more.");
  });

  it('a database from before the migration: sent once more without the name, and posts', async () => {
    replies.push(oldDatabase('group_messages'));
    expect(await kind(lib.sendGroupEntry(groupEntry, 'ws', 'me', () => true))).toBe('sent');
    expect(inserts('group_messages')).toHaveLength(2);
    expect(inserts('group_messages')[1]).toEqual({ group_id: 'g', body: 'hi', image_paths: [], client_msg_id: 'm1' });
  });

  it('a database from before the migration, sender gone meanwhile: nothing is sent without the name', async () => {
    replies.push(oldDatabase('group_messages'));
    expect(await kind(lib.sendGroupEntry(groupEntry, 'ws', 'me', beforeTheInsert('group_messages')))).toBe(WAIT);
    expect(inserts('group_messages')).toHaveLength(1);
  });
});

describe('writerNotNameable', () => {
  it('is only the missing right to set the column, never the row-level refusal or a signed-out answer', () => {
    expect(lib.writerNotNameable({ code: '42501', message: 'permission denied for table meals' }, 403)).toBe(true);
    expect(lib.writerNotNameable({ code: '42501', message: 'permission denied for table group_messages' }, 403)).toBe(true);
    expect(lib.writerNotNameable({ code: '42501', message: 'new row violates row-level security policy for table "meals"' }, 403)).toBe(false);
    expect(lib.writerNotNameable({ code: '42501', message: 'permission denied' }, 403)).toBe(false);
    expect(lib.writerNotNameable({ code: '42501', message: 'permission denied for table meals' }, 401)).toBe(false);
    expect(lib.writerNotNameable({ code: '23505', message: 'permission denied for table meals' }, 409)).toBe(false);
    expect(lib.writerNotNameable({ message: 'Network request failed' }, undefined)).toBe(false);
  });
});
