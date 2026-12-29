import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// A photo goes up as two files (full size, then the thumbnail), and a slow first file can take a minute. If the writer
// is no longer the one signed in by then, the next file is not even tried: nothing goes out under another person.
// (Storage refuses a file in someone else's folder anyway; that refusal stays the safety net. Seen on the simulator,
// 26 Dec 2026: both thumbnails were tried while the other client was signed in, and answered 400.)
const uploads: string[] = [];
const stored: string[] = [];
const inserts: string[] = [];
let afterUpload: (path: string) => void = () => undefined;
/** What storage answers for a file (null: stored). */
let uploadError: (path: string) => { statusCode: string; message: string } | null = () => null;
const alreadyThere = { statusCode: '409', message: 'The resource already exists' };
function upload(path: string) {
  uploads.push(path);
  afterUpload(path);
  const error = uploadError(path);
  if (!error) stored.push(path);
  return Promise.resolve({ error });
}

vi.mock('./supabase', () => {
  const chain = (table: string): Record<string, unknown> => {
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'single']) b[m] = () => b;
    b.insert = () => (inserts.push(table), b);
    b.then = (ok: (r: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve({ error: null, status: 200, data: { id: 'row' } }).then(ok, bad);
    return b;
  };
  return {
    supabase: {
      auth: { onAuthStateChange: () => undefined, getSession: () => Promise.resolve({ data: { session: { user: { id: 'me' } } } }) },
      from: (table: string) => chain(table),
      storage: { from: () => ({ upload }) },
    },
  };
});
vi.mock('./access', () => ({ isPausedRefusal: () => false, reportPausedRefusal: () => undefined }));
vi.mock('./access-check', () => ({ confirmPaused: () => Promise.resolve(false) }));
vi.mock('./error-reporting', () => ({ reportError: vi.fn() }));
vi.mock('./realtime', () => ({ subscribeChanges: () => undefined }));
vi.mock('./outbox-files', () => ({ photoUri: (u: string) => u }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));

import type { FoodBackend } from './food-send';
import type { FoodOp } from './food-queue';
import type { OutboxSendError as Err } from './outbox';

// Imported after the mocks (a static import of these pulls in the real native modules in this setup).
let lib: {
  sendFoodOpWith: typeof import('./food-send').sendFoodOpWith;
  sendGroupEntry: typeof import('./groups-api').sendGroupEntry;
  sendEntry: typeof import('./messages-api').sendEntry;
  sendAsOutbox: typeof import('./send-as').sendAsOutbox;
  noteSession: typeof import('./me').noteSession;
  OutboxSendError: typeof Err;
};
const realFetch = globalThis.fetch;
beforeAll(async () => {
  // A local photo file is read with fetch(file://…).
  globalThis.fetch = (() => Promise.resolve({ arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)) })) as unknown as typeof fetch;
  lib = {
    sendFoodOpWith: (await import('./food-send')).sendFoodOpWith,
    sendGroupEntry: (await import('./groups-api')).sendGroupEntry,
    sendEntry: (await import('./messages-api')).sendEntry,
    sendAsOutbox: (await import('./send-as')).sendAsOutbox,
    noteSession: (await import('./me')).noteSession,
    OutboxSendError: (await import('./outbox')).OutboxSendError,
  };
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

type Session = Parameters<typeof import('./me').noteSession>[0];
const signedIn = (id: string) => lib.noteSession({ user: { id } } as unknown as Session);
const WAIT = 'network:Waiting for its writer to be signed in.';

async function kind(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'sent';
  } catch (e) {
    return e instanceof lib.OutboxSendError ? `${e.kind}:${e.message}` : `other:${String(e)}`;
  }
}

const photo = (id: string) => ({ id, ext: 'webp', fullUri: `file:///${id}.webp`, thumbUri: `file:///${id}-thumb.webp` });
type Entry = Parameters<typeof import('./groups-api').sendGroupEntry>[0];
const entry = (...ids: string[]) => ({ id: 'e', conversationId: 'c', body: '', photos: ids.map(photo), clientMsgId: 'm1' }) as unknown as Entry;

beforeEach(() => {
  uploads.length = 0;
  stored.length = 0;
  inserts.length = 0;
  afterUpload = () => undefined;
  uploadError = () => null;
  signedIn('me');
});

describe('a meal photo', () => {
  const meal = {
    opId: 'o', createdAt: '2026-12-26T12:00:00.000Z', state: 'sending', kind: 'save', dropPaths: [],
    localPhoto: { ext: 'webp', fullUri: 'file:///full.webp', thumbUri: 'file:///thumb.webp' },
    meal: { id: 'm', workspaceId: 'ws', eatenAt: '2026-12-26T12:00:00.000Z', eatenOn: '2026-12-26', name: 'Lunch', note: '', macros: { calories: 1, protein: null, carbs: null, fat: null }, photo: { path: 'ws/me/m.webp', thumbPath: 'ws/me/m-thumb.webp' }, items: [] },
  } as unknown as FoodOp;
  const db = (sent: string[], onUpload: () => void = () => undefined) =>
    ({
      upload: (path: string) => (sent.push(`upload ${path}`), onUpload(), Promise.resolve()),
      insertMeal: () => (sent.push('insert'), Promise.resolve(null)),
      updateMeal: () => Promise.resolve({ error: null, rows: 1 }),
      removeQuietly: () => Promise.resolve(),
    }) as unknown as FoodBackend;

  it('the thumbnail is not tried once someone else is signed in; the meal waits for its writer', async () => {
    const sent: string[] = [];
    let here = true;
    expect(await kind(lib.sendFoodOpWith(db(sent, () => (here = false)), meal, () => here, 'me'))).toBe(WAIT);
    expect(sent).toEqual(['upload ws/me/m.webp']);
  });

  it('someone else signs in during the thumbnail: no meal is saved, it waits for its writer', async () => {
    const sent: string[] = [];
    let here = true;
    const onUpload = () => {
      if (sent.length === 2) here = false;
    };
    expect(await kind(lib.sendFoodOpWith(db(sent, onUpload), meal, () => here, 'me'))).toBe(WAIT);
    expect(sent).toEqual(['upload ws/me/m.webp', 'upload ws/me/m-thumb.webp']);
  });

  it('both files and the meal go while the writer stays signed in', async () => {
    const sent: string[] = [];
    expect(await kind(lib.sendFoodOpWith(db(sent), meal, () => true, 'me'))).toBe('sent');
    expect(sent.slice(0, 3)).toEqual(['upload ws/me/m.webp', 'upload ws/me/m-thumb.webp', 'insert']);
  });
});

describe('a group photo', () => {
  it('the thumbnail is not tried once someone else is signed in; the message waits', async () => {
    afterUpload = () => signedIn('someone-else');
    const guarded = lib.sendAsOutbox('me', (e: Entry, here) => lib.sendGroupEntry(e, 'ws', 'me', here));
    expect(await kind(guarded(entry('p1')))).toBe(WAIT);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).not.toContain('thumb');
    expect(inserts).toEqual([]);
  });

  // The row names no sender, so the database would save it under whoever is signed in by then.
  it('someone else signs in during the last thumbnail: no message is inserted, it waits for its writer', async () => {
    afterUpload = (path) => {
      if (path.includes('p2') && path.includes('thumb')) signedIn('someone-else');
    };
    const guarded = lib.sendAsOutbox('me', (e: Entry, here) => lib.sendGroupEntry(e, 'ws', 'me', here));
    expect(await kind(guarded(entry('p1', 'p2')))).toBe(WAIT);
    expect(uploads).toHaveLength(4);
    expect(inserts).toEqual([]);
  });

  it('two photos: the second photo is not started either', async () => {
    afterUpload = (path) => {
      if (path.includes('thumb')) signedIn('someone-else');
    };
    const guarded = lib.sendAsOutbox('me', (e: Entry, here) => lib.sendGroupEntry(e, 'ws', 'me', here));
    expect(await kind(guarded(entry('p1', 'p2')))).toBe(WAIT);
    expect(uploads).toHaveLength(2); // photo 1 only: full size and thumbnail
    expect(uploads.join(' ')).not.toContain('p2');
    expect(inserts).toEqual([]);
  });

  it('back as the writer: the full-size file already there counts as uploaded, only the thumbnail goes up, one message', async () => {
    uploadError = (path) => (path.includes('thumb') ? null : alreadyThere);
    const guarded = lib.sendAsOutbox('me', (e: Entry, here) => lib.sendGroupEntry(e, 'ws', 'me', here));
    expect(await kind(guarded(entry('p1')))).toBe('sent');
    expect(uploads).toHaveLength(2);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toContain('thumb');
    expect(inserts).toEqual(['group_messages']);
  });

  it('all files and the message go while the writer stays signed in', async () => {
    const guarded = lib.sendAsOutbox('me', (e: Entry, here) => lib.sendGroupEntry(e, 'ws', 'me', here));
    expect(await kind(guarded(entry('p1', 'p2')))).toBe('sent');
    expect(uploads).toHaveLength(4);
    expect(inserts).toEqual(['group_messages']);
  });
});

describe('a photo in a message to the coach', () => {
  it('the thumbnail is not tried once someone else is signed in; the message waits (not "Couldn\'t upload")', async () => {
    afterUpload = () => signedIn('someone-else');
    const guarded = lib.sendAsOutbox('me', (e: Entry, here) => lib.sendEntry(e, 'ws', here));
    expect(await kind(guarded(entry('p1')))).toBe(WAIT);
    expect(uploads).toHaveLength(1);
    expect(inserts).toEqual([]);
  });

  // The message row names no sender, so the database would save it under whoever is signed in: a coach of the same
  // workspace who signs in during the last upload must not post it (and the writer must not post it a second time).
  it('someone else signs in during the last thumbnail: no message is inserted, it waits for its writer', async () => {
    afterUpload = (path) => {
      if (path.includes('p2') && path.includes('thumb')) signedIn('the-coach');
    };
    const guarded = lib.sendAsOutbox('me', (e: Entry, here) => lib.sendEntry(e, 'ws', here));
    expect(await kind(guarded(entry('p1', 'p2')))).toBe(WAIT);
    expect(uploads).toHaveLength(4);
    expect(inserts).toEqual([]);
  });

  it('the same without the queue around it: sendEntry itself stops before the insert', async () => {
    let here = true;
    afterUpload = (path) => {
      if (path.includes('thumb')) here = false;
    };
    expect(await kind(lib.sendEntry(entry('p1'), 'ws', () => here))).toBe(WAIT);
    expect(uploads).toHaveLength(2);
    expect(inserts).toEqual([]);
  });

  it('back as the writer: the full-size file already there counts as uploaded, only the thumbnail goes up, one message', async () => {
    uploadError = (path) => (path.includes('thumb') ? null : alreadyThere);
    const guarded = lib.sendAsOutbox('me', (e: Entry, here) => lib.sendEntry(e, 'ws', here));
    expect(await kind(guarded(entry('p1')))).toBe('sent');
    expect(uploads).toHaveLength(2);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toContain('thumb');
    expect(inserts).toEqual(['messages']);
  });

  it('all files and the message go while the writer stays signed in', async () => {
    const guarded = lib.sendAsOutbox('me', (e: Entry, here) => lib.sendEntry(e, 'ws', here));
    expect(await kind(guarded(entry('p1')))).toBe('sent');
    expect(uploads).toHaveLength(2);
    expect(inserts).toEqual(['messages']);
  });

  // The chat passes the queue's own check on: expired-session-queues.test.ts, "the four queues are wired that way".
});
