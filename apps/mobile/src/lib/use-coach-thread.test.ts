import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unreadCount } from '@caltracker/shared';
import type { CoachMessageRow } from './coach-chat-logic';

// The real useCoachThread, rendered with the fake hook runtime, against a small pretend server (pages of 3).
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
const api = vi.hoisted(() => ({ loadMessages: vi.fn(), loadEarlier: vi.fn(), loadReads: vi.fn() }));
vi.mock('./messages-api', async () => ({ PAGE_SIZE: 3, ...api, toMessage: (await import('./coach-chat-logic')).toCoachMessage }));

const { mount, unmount } = await import('./fake-hooks');
const { useCoachThread, HELD_PAGES_MAX } = await import('./use-coach-thread');
const { toCoachMessage } = await import('./coach-chat-logic');
const { photoStillShown } = await import('./group-logic');
type State = ReturnType<typeof useCoachThread>;

const stamp = (n: number) => new Date(Date.UTC(2026, 11, 26, 10, n)).toISOString();
const row = (n: number, over: Partial<CoachMessageRow> = {}): CoachMessageRow => ({
  id: `m${String(n).padStart(2, '0')}`,
  sender_id: 'coach',
  body: `words ${n}`,
  image_paths: [],
  client_msg_id: `c${n}`,
  created_at: stamp(n),
  edited_at: null,
  deleted_at: null,
  ...over,
});
/** What delete_own_message leaves: fallback words, no photos, deleted_at. */
const deleted = (r: CoachMessageRow): CoachMessageRow => ({ ...r, body: 'This message was deleted', image_paths: [], deleted_at: stamp(59) });

// The pretend server: every read answers from `rows` as they are at that moment, newest first, a page at a time.
let rows: CoachMessageRow[] = [];
const newestFirst = () => [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || (a.id < b.id ? 1 : -1));
const serve = () => {
  api.loadMessages.mockImplementation(() => Promise.resolve(newestFirst().slice(0, 3)));
  api.loadEarlier.mockImplementation((_id: string, before: string) =>
    Promise.resolve(newestFirst().filter((r) => Date.parse(r.created_at) <= Date.parse(before)).slice(0, 3)),
  );
};
const change = (n: number, to: (r: CoachMessageRow) => CoachMessageRow) => (rows = rows.map((r) => (r.id === row(n).id ? to(r) : r)));
const later = <T,>() => {
  let finish!: (v: T) => void;
  let fail!: (e: Error) => void;
  const promise = new Promise<T>((res, rej) => ((finish = res), (fail = rej)));
  return { promise, finish, fail };
};
const flush = () => new Promise((r) => setTimeout(r, 0));

let view: ReturnType<typeof mount>;
const state = () => view.result() as State;
// The unread number of every render (the Today, tab and app icon badges show it).
let unreadSeen: number[] = [];
const ids = () => state().messages.map((m) => Number(m.id.slice(1)));
const held = (n: number) => state().messages.find((m) => m.id === row(n).id);

beforeEach(() => {
  rows = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => row(n));
  api.loadMessages.mockReset();
  api.loadEarlier.mockReset();
  api.loadReads.mockReset().mockResolvedValue({ mine: null, theirs: null });
  serve();
  unreadSeen = [];
  view = mount(() => {
    const s = useCoachThread('me');
    unreadSeen.push(unreadCount(s.messages, 'me', s.myReadAt));
    return s;
  });
});
afterEach(() => unmount());

describe('useCoachThread: reading', () => {
  it('the first read shows the newest page, with more to show; a short page has no more', async () => {
    expect(await state().readAgain('c')).toEqual(['m08', 'm07', 'm06']);
    expect(ids()).toEqual([6, 7, 8]);
    expect(state().hasMore).toBe(true);
    expect(api.loadEarlier).not.toHaveBeenCalled();
    rows = [row(1), row(2)];
    await state().readAgain('c');
    expect(ids()).toEqual([1, 2]);
    expect(state().hasMore).toBe(false);
  });

  it('"Show earlier" adds one older page at a time and ends at the start', async () => {
    await state().readAgain('c');
    expect(await state().loadEarlier('c')).toEqual(['m06', 'm05', 'm04']);
    expect(ids()).toEqual([4, 5, 6, 7, 8]);
    expect(state().hasMore).toBe(true);
    await state().loadEarlier('c');
    await state().loadEarlier('c');
    expect(ids()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(state().hasMore).toBe(false);
  });

  it('the newest page fails: the read throws and what is shown stays', async () => {
    await state().readAgain('c');
    api.loadMessages.mockRejectedValueOnce(new Error('offline'));
    await expect(state().readAgain('c')).rejects.toThrow('offline');
    expect(ids()).toEqual([6, 7, 8]);
    expect(state().hasMore).toBe(true);
  });
});

describe('useCoachThread: an edit or delete missed while the phone slept or was offline', () => {
  beforeEach(async () => {
    rows = rows.map((r) => (r.id === 'm02' ? { ...r, body: 'my address is 5 Test Lane', image_paths: ['w/c/photo.webp'] } : r));
    await state().readAgain('c');
    await state().loadEarlier('c');
    await state().loadEarlier('c');
    await state().loadEarlier('c');
    expect(held(2)).toMatchObject({ body: 'my address is 5 Test Lane', imagePaths: ['w/c/photo.webp'], removed: false });
    api.loadMessages.mockClear();
    api.loadEarlier.mockClear();
  });

  it('a message from an earlier page deleted meanwhile: back in the app, its words and photo are gone', async () => {
    change(2, deleted); // nothing is heard live: the phone was asleep
    expect(photoStillShown(state().messages, 'm02')).toBe(true);
    await state().readAgain('c');
    expect(held(2)).toMatchObject({ body: 'This message was deleted', imagePaths: [], removed: true });
    expect(JSON.stringify(state().messages)).not.toContain('5 Test Lane');
    expect(photoStillShown(state().messages, 'm02')).toBe(false);
  });

  it('the reader keeps their place: the same messages are held, read again page by page', async () => {
    change(2, deleted);
    await state().readAgain('c');
    expect(ids()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(state().hasMore).toBe(false);
    expect(api.loadMessages).toHaveBeenCalledTimes(1);
    expect(api.loadEarlier.mock.calls.map((c) => c[1] as string)).toEqual([stamp(6), stamp(4), stamp(2)]);
  });

  it('a message edited meanwhile shows its new words', async () => {
    change(3, (r) => ({ ...r, body: 'corrected words', edited_at: stamp(50) }));
    await state().readAgain('c');
    expect(held(3)).toMatchObject({ body: 'corrected words', editedAt: stamp(50) });
  });

  it('a message the server no longer returns at all is gone', async () => {
    rows = rows.filter((r) => r.id !== 'm05');
    await state().readAgain('c');
    expect(ids()).toEqual([1, 2, 3, 4, 6, 7, 8]);
  });

  it('an earlier page cannot be read again: its messages were not checked, so they are not shown; "Show earlier" reads them', async () => {
    change(2, deleted);
    api.loadEarlier.mockImplementationOnce(() => Promise.resolve(newestFirst().filter((r) => Date.parse(r.created_at) <= Date.parse(stamp(6))).slice(0, 3)));
    api.loadEarlier.mockRejectedValueOnce(new Error('offline'));
    await state().readAgain('c');
    expect(ids()).toEqual([4, 5, 6, 7, 8]);
    expect(state().hasMore).toBe(true);
    expect(JSON.stringify(state().messages)).not.toContain('5 Test Lane');
    serve();
    await state().loadEarlier('c');
    expect(held(2)).toMatchObject({ removed: true });
  });

  it(`a fresh read goes back ${HELD_PAGES_MAX} pages at most; older messages are dropped and can be shown again`, async () => {
    rows = Array.from({ length: 40 }, (_, i) => row(i + 1));
    await state().readAgain('c');
    for (let i = 0; i < 20; i++) await state().loadEarlier('c');
    expect(ids()).toHaveLength(40);
    api.loadMessages.mockClear();
    api.loadEarlier.mockClear();
    await state().readAgain('c');
    expect(api.loadMessages.mock.calls.length + api.loadEarlier.mock.calls.length).toBe(HELD_PAGES_MAX);
    expect(state().hasMore).toBe(true);
    // Pages after the first repeat their boundary message, so 10 reads of 3 hold 3 + 9 × 2 messages.
    expect(ids()).toEqual(Array.from({ length: 21 }, (_, i) => i + 20));
  });
});

describe('useCoachThread: live changes and reads that cross', () => {
  it('a message that arrives during a read stays, and a delete heard during it is not undone by the older answer', async () => {
    await state().readAgain('c');
    const slow = later<CoachMessageRow[]>();
    api.loadMessages.mockReturnValueOnce(slow.promise);
    const read = state().readAgain('c');
    state().live(toCoachMessage(row(9)));
    state().live(toCoachMessage(deleted(row(7))));
    slow.finish([row(8), row(7), row(6)]);
    await read;
    expect(ids()).toEqual([6, 7, 8, 9]);
    expect(held(7)).toMatchObject({ removed: true });
  });

  it('what was heard before a read began is not put back: only the server answer counts', async () => {
    await state().readAgain('c');
    state().live(toCoachMessage(row(9)));
    expect(ids()).toEqual([6, 7, 8, 9]);
    await state().readAgain('c'); // the server has no message 9
    expect(ids()).toEqual([6, 7, 8]);
  });

  it('an older read that ends after a newer one was shown is dropped', async () => {
    const slow = later<CoachMessageRow[]>();
    api.loadMessages.mockReturnValueOnce(slow.promise);
    const first = state().readAgain('c');
    change(8, deleted);
    await state().readAgain('c');
    slow.finish([row(8), row(7), row(6)]);
    expect(await first).toEqual([]);
    expect(held(8)).toMatchObject({ removed: true });
  });

  it('an older read that ends after a newer one failed is still shown', async () => {
    const slow = later<CoachMessageRow[]>();
    api.loadMessages.mockReturnValueOnce(slow.promise);
    const first = state().readAgain('c');
    api.loadMessages.mockRejectedValueOnce(new Error('offline'));
    await expect(state().readAgain('c')).rejects.toThrow();
    slow.finish([row(8), row(7), row(6)]);
    await first;
    expect(ids()).toEqual([6, 7, 8]);
  });

  it('a change heard for a message older than the ones held is not shown alone above a gap; "Show earlier" reads it', async () => {
    await state().readAgain('c');
    change(2, deleted);
    state().live(toCoachMessage(deleted(row(2))));
    expect(ids()).toEqual([6, 7, 8]);
    await state().loadEarlier('c');
    expect(ids()).toEqual([4, 5, 6, 7, 8]);
    await state().loadEarlier('c');
    expect(held(2)).toMatchObject({ removed: true });
  });

  it('an earlier page asked for before a delete was heard cannot bring the words back', async () => {
    await state().readAgain('c');
    const slow = later<CoachMessageRow[]>();
    api.loadEarlier.mockReturnValueOnce(slow.promise);
    const page = state().loadEarlier('c');
    state().live(toCoachMessage(deleted(row(5))));
    expect(ids()).toEqual([6, 7, 8]);
    slow.finish([row(6), row(5), row(4)]);
    await page;
    expect(ids()).toEqual([4, 5, 6, 7, 8]);
    expect(held(5)).toMatchObject({ body: 'This message was deleted', removed: true });
  });

  it('an earlier page that ends after the thread was read again still continues it: shown', async () => {
    await state().readAgain('c');
    const slow = later<CoachMessageRow[]>();
    api.loadEarlier.mockReturnValueOnce(slow.promise);
    const page = state().loadEarlier('c');
    await state().readAgain('c');
    slow.finish([row(6), row(5), row(4)]);
    expect(await page).toEqual(['m06', 'm05', 'm04']);
    expect(ids()).toEqual([4, 5, 6, 7, 8]);
    expect(state().hasMore).toBe(true);
    await flush();
  });

  it('an earlier page that ends after a read that stopped short of it is dropped: never shown above a gap', async () => {
    await state().readAgain('c');
    await state().loadEarlier('c');
    expect(ids()).toEqual([4, 5, 6, 7, 8]);
    const slow = later<CoachMessageRow[]>();
    api.loadEarlier.mockReturnValueOnce(slow.promise);
    const page = state().loadEarlier('c');
    // Back in the app with bad signal: the newest page is read, the earlier one is not.
    api.loadEarlier.mockRejectedValueOnce(new Error('no signal'));
    await state().readAgain('c');
    expect(ids()).toEqual([6, 7, 8]);
    slow.finish([row(4), row(3), row(2)]);
    expect(await page).toEqual([]);
    expect(ids()).toEqual([6, 7, 8]);
    expect(state().hasMore).toBe(true);
    await flush();
  });

  it('"Show earlier" tapped while the thread is being read again: its page stays when that read ends', async () => {
    await state().readAgain('c');
    const slow = later<CoachMessageRow[]>();
    api.loadMessages.mockReturnValueOnce(slow.promise);
    const read = state().readAgain('c');
    expect(await state().loadEarlier('c')).toEqual(['m06', 'm05', 'm04']);
    expect(ids()).toEqual([4, 5, 6, 7, 8]);
    slow.finish([row(8), row(7), row(6)]);
    await read;
    expect(ids()).toEqual([4, 5, 6, 7, 8]);
    expect(state().hasMore).toBe(true);
    // "Show earlier" goes on from there.
    await state().loadEarlier('c');
    expect(ids()).toEqual([2, 3, 4, 5, 6, 7, 8]);
  });

  it('a page kept that way keeps a delete heard meanwhile, and the last page still ends "Show earlier"', async () => {
    rows = [4, 5, 6, 7, 8].map((n) => row(n));
    serve();
    await state().readAgain('c');
    const slow = later<CoachMessageRow[]>();
    api.loadMessages.mockReturnValueOnce(slow.promise);
    const read = state().readAgain('c');
    await state().loadEarlier('c');
    await state().loadEarlier('c');
    expect(ids()).toEqual([4, 5, 6, 7, 8]);
    expect(state().hasMore).toBe(false);
    state().live(toCoachMessage(deleted(row(5))));
    slow.finish([row(8), row(7), row(6)]);
    await read;
    expect(ids()).toEqual([4, 5, 6, 7, 8]);
    expect(held(5)).toMatchObject({ body: 'This message was deleted', removed: true });
    expect(state().hasMore).toBe(false);
  });

  it('a page added during a read that then stops short of it is not kept above a gap', async () => {
    await state().readAgain('c');
    await state().loadEarlier('c');
    expect(ids()).toEqual([4, 5, 6, 7, 8]);
    const slow = later<CoachMessageRow[]>();
    api.loadMessages.mockReturnValueOnce(slow.promise);
    const read = state().readAgain('c');
    await state().loadEarlier('c');
    expect(ids()).toEqual([2, 3, 4, 5, 6, 7, 8]);
    api.loadEarlier.mockRejectedValueOnce(new Error('no signal'));
    slow.finish([row(8), row(7), row(6)]);
    await read;
    expect(ids()).toEqual([6, 7, 8]);
    expect(state().hasMore).toBe(true);
  });

  it('when everything is held, a late change to any message is shown', async () => {
    rows = [row(1), row(2)];
    await state().readAgain('c');
    state().live(toCoachMessage(deleted(row(1))));
    expect(held(1)).toMatchObject({ removed: true });
  });
});

describe('useCoachThread: the read marks arrive with the messages', () => {
  it('reads both for this person and shows them together', async () => {
    api.loadReads.mockResolvedValue({ mine: stamp(7), theirs: stamp(3) });
    await state().readAgain('c');
    expect(api.loadReads).toHaveBeenCalledWith('c', 'me');
    expect(state()).toMatchObject({ myReadAt: stamp(7), theirReadAt: stamp(3) });
    expect(unreadSeen.at(-1)).toBe(1);
  });

  it('a cold start with slow read marks: no message is shown, and nothing counts as unread, until they arrive', async () => {
    const slow = later<{ mine: string | null; theirs: string | null }>();
    api.loadReads.mockReturnValueOnce(slow.promise);
    const read = state().readAgain('c');
    await flush(); // the messages have answered, the read marks have not
    expect(ids()).toEqual([]);
    slow.finish({ mine: stamp(8), theirs: null });
    await read;
    expect(ids()).toEqual([6, 7, 8]);
    expect(Math.max(...unreadSeen)).toBe(0);
  });

  it('no render ever counts more unread than there are (2 of the 3 here)', async () => {
    api.loadReads.mockResolvedValue({ mine: stamp(6), theirs: null });
    await state().readAgain('c');
    expect(unreadSeen.at(-1)).toBe(2);
    expect(Math.max(...unreadSeen)).toBe(2);
  });

  it('the read marks fail on a cold start: the read throws, no message is shown and nothing counts as unread', async () => {
    api.loadReads.mockRejectedValueOnce(new Error('Could not load read state'));
    await expect(state().readAgain('c')).rejects.toThrow('Could not load read state');
    expect(ids()).toEqual([]);
    expect(state().hasMore).toBe(false);
    expect(Math.max(...unreadSeen)).toBe(0);
  });

  it('the read marks fail later: what is shown stays as it was, with the marks held', async () => {
    api.loadReads.mockResolvedValue({ mine: stamp(8), theirs: stamp(2) });
    await state().readAgain('c');
    rows = [...rows, row(9)];
    api.loadReads.mockRejectedValueOnce(new Error('offline'));
    await expect(state().readAgain('c')).rejects.toThrow('offline');
    expect(ids()).toEqual([6, 7, 8]);
    expect(state()).toMatchObject({ myReadAt: stamp(8), theirReadAt: stamp(2) });
    expect(Math.max(...unreadSeen)).toBe(0);
  });

  it('a read mark never moves back, and one heard live moves the right side', async () => {
    api.loadReads.mockResolvedValue({ mine: stamp(8), theirs: stamp(2) });
    await state().readAgain('c');
    api.loadReads.mockResolvedValue({ mine: stamp(5), theirs: null });
    await state().readAgain('c');
    expect(state()).toMatchObject({ myReadAt: stamp(8), theirReadAt: stamp(2) });
    state().heardRead('coach', stamp(7));
    state().heardRead('me', stamp(9));
    state().heardRead('me', stamp(4));
    expect(state()).toMatchObject({ myReadAt: stamp(9), theirReadAt: stamp(7) });
  });
});
