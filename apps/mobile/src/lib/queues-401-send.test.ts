import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// An HTTP 401 means the sign-in could not be refreshed (public key only): the item waits and is retried, like no signal.
type Reply = { error: { code?: string; message: string; hint?: string } | null; status: number; data?: unknown };
const replies: Reply[] = [];
const sessionBox: { current: { user: { id: string } } | null } = { current: { user: { id: 'me' } } };

vi.mock('./supabase', () => {
  const chain = (): Record<string, unknown> => {
    const b: Record<string, unknown> = {};
    for (const m of ['insert', 'update', 'delete', 'select', 'eq', 'single']) b[m] = () => b;
    b.then = (ok: (r: Reply) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(replies.shift() ?? { error: null, status: 200, data: [] }).then(ok, bad);
    return b;
  };
  return { supabase: { auth: { onAuthStateChange: () => undefined, getSession: () => Promise.resolve({ data: { session: sessionBox.current } }) }, from: () => chain(), storage: { from: () => ({ upload: () => Promise.resolve(replies.shift()), remove: () => Promise.resolve({}) }) } } };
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
import type { sendFoodOp as SendFoodOp } from './food-api';
import type { sendEntry as SendEntry } from './messages-api';
import type { sendGroupEntry as SendGroupEntry } from './groups-api';
import type { insertMessage as InsertMessage } from './messages-api';
import type { OutboxSendError as Err } from './outbox';

// Imported after the mocks (a static import of these pulls in the real native modules in this setup).
let insertMessage: typeof InsertMessage;
let sendGroupEntry: typeof SendGroupEntry;
let sendEntry: typeof SendEntry;
let sendFoodOp: typeof SendFoodOp;
let OutboxSendError: typeof Err;
beforeAll(async () => {
  ({ insertMessage } = await import('./messages-api'));
  ({ sendGroupEntry } = await import('./groups-api'));
  ({ sendEntry } = await import('./messages-api'));
  ({ sendFoodOp } = await import('./food-api'));
  ({ OutboxSendError } = await import('./outbox'));
});

const rls = { code: '42501', message: 'permission denied' };
const expired = { code: 'PGRST301', message: 'JWT expired' };
const serverDown = { code: '', message: 'Internal Server Error' };

async function kind(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'sent';
  } catch (e) {
    return e instanceof OutboxSendError ? `${e.kind}:${e.message}` : 'other';
  }
}

const msg = { conversation_id: 'c', body: 'hi', image_paths: [], client_msg_id: 'm1' } as unknown as Parameters<typeof insertMessage>[0];
const groupEntry = { id: 'e', conversationId: 'g', body: 'hi', photos: [], clientMsgId: 'm1' } as unknown as Parameters<typeof sendGroupEntry>[0];
const del = { opId: 'o', createdAt: '2026-11-07T12:00:00.000Z', state: 'sending', kind: 'delete', mealId: 'm', dropPaths: [] } as unknown as FoodOp;
const save = {
  opId: 'o', createdAt: '2026-11-07T12:00:00.000Z', state: 'sending', kind: 'save', localPhoto: null, dropPaths: [],
  meal: { id: 'm', workspaceId: 'ws', eatenAt: '2026-11-07T12:00:00.000Z', eatenOn: '2026-11-07', name: 'L', note: '', macros: { calories: 1, protein: null, carbs: null, fat: null }, photo: null, coachMealId: null },
} as unknown as FoodOp;

beforeEach(() => {
  replies.length = 0;
  sessionBox.current = { user: { id: 'me' } };
});

describe.each([
  ['message', () => insertMessage(msg, 'me'), "You can't message your coach any more."],
  ['group post', () => sendGroupEntry(groupEntry, 'ws', 'me'), "You can't post in this group any more."],
])('%s send', (_n, send, words) => {
  it('waits (like no signal) on 401 + 42501', async () => {
    replies.push({ error: rls, status: 401 });
    expect(await kind(send())).toMatch(/^network:/);
  });
  it('waits on 401 PGRST301', async () => {
    replies.push({ error: expired, status: 401 });
    expect(await kind(send())).toMatch(/^network:/);
  });
  it('still refuses with today\'s words on 403 + 42501', async () => {
    replies.push({ error: rls, status: 403 });
    expect(await kind(send())).toBe(`refused:${words}`);
  });
  it('is unchanged on 500 (refused, needs a tap)', async () => {
    replies.push({ error: serverDown, status: 500 });
    expect(await kind(send())).toMatch(/^refused:/);
  });
});

describe.each([
  ['meal save', save, "You can't log meals with this coach any more."],
  ['meal delete', del, "Couldn't delete this meal. Please try again."],
])('%s', (_n, op, words) => {
  it('waits on 401 + 42501', async () => {
    replies.push({ error: rls, status: 401 });
    expect(await kind(sendFoodOp(op))).toMatch(/^network:/);
  });
  it('waits on 401 PGRST301', async () => {
    replies.push({ error: expired, status: 401 });
    expect(await kind(sendFoodOp(op))).toMatch(/^network:/);
  });
  it('refuses with today\'s words on 403 + 42501', async () => {
    replies.push({ error: rls, status: 403 });
    const r = await kind(sendFoodOp(op));
    // a delete has no 42501 wording: it was and stays the generic delete line
    expect(r).toBe(`refused:${words}`);
  });
  it('is unchanged on 500', async () => {
    replies.push({ error: serverDown, status: 500 });
    expect(await kind(sendFoodOp(op))).toMatch(/^refused:/);
  });
});

describe('photo upload (storage answers HTTP 400 with statusCode "403", never 401)', () => {
  const photo = { id: 'p', fullUri: 'f', thumbUri: 't', ext: 'webp' };
  const rlsLine = { name: 'StorageApiError', status: 400, statusCode: '403', message: 'new row violates row-level security policy' };
  const expiredLine = { ...rlsLine, message: '"exp" claim timestamp check failed' };
  const brokenLine = { ...rlsLine, message: 'JWS Protected Header is invalid' };
  const photoEntry = { id: 'e', conversationId: 'c', body: '', photos: [photo], clientMsgId: 'm1' } as unknown as Parameters<typeof sendGroupEntry>[0];
  const photoMeal = { ...(save as { meal: object }), meal: { ...(save as { meal: object }).meal, photo: { path: 'a', thumbPath: 'b', width: 1, height: 1 } }, localPhoto: photo } as unknown as FoodOp;
  const uploads: [string, () => Promise<unknown>, string][] = [
    ['message', () => sendEntry(photoEntry, 'ws'), "photo:Couldn't upload the photo. Please try again."],
    ['group post', () => sendGroupEntry(photoEntry, 'ws', 'me'), "photo:Couldn't upload the photo. Please try again."],
    ['meal', () => sendFoodOp(photoMeal), "photo:Couldn't upload the photo. Please try again."],
  ];
  beforeEach(() => {
    vi.stubGlobal('fetch', () => Promise.resolve({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) }));
  });
  describe.each(uploads)('%s', (_n, send, today) => {
    it('waits when there is no sign-in and the answer is the row-level-security line', async () => {
      sessionBox.current = null;
      replies.push({ error: rlsLine, status: 400 });
      expect(await kind(send())).toMatch(/^network:/);
    });
    it('is refused as today when signed in and the answer is the row-level-security line', async () => {
      replies.push({ error: rlsLine, status: 400 });
      expect(await kind(send())).toBe(today);
    });
    it('waits on an expired token even with a session', async () => {
      replies.push({ error: expiredLine, status: 400 });
      expect(await kind(send())).toMatch(/^network:/);
    });
    it('waits on a broken token even with a session', async () => {
      replies.push({ error: brokenLine, status: 400 });
      expect(await kind(send())).toMatch(/^network:/);
    });
  });
});

describe('a failed refresh at launch (no user known)', () => {
  it('keeps a coach message waiting instead of refusing it', async () => {
    sessionBox.current = null;
    expect(await kind(sendEntry({ id: 'e', conversationId: 'c', body: 'hi', photos: [], clientMsgId: 'm1' } as unknown as Parameters<typeof sendEntry>[0], 'ws'))).toMatch(/^network:/);
  });
});
