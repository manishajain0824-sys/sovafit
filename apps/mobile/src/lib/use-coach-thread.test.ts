import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unreadCount } from '@caltracker/shared';
import type { CoachMessageRow } from './coach-chat-logic';

// The real useCoachThread, rendered with the fake hook runtime, against a small pretend server (pages of 3).
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
const api = vi.hoisted(() => ({ loadMessages: vi.fn(), loadEarlier: vi.fn(), loadReads: vi.fn() }));
vi.mock('./messages-api', async () => ({ PAGE_SIZE: 3, MESSAGE_COLUMNS: 'cols', ...api, toMessage: (await import('./coach-chat-logic')).toCoachMessage }));
const search = vi.hoisted(() => ({ loadAround: vi.fn(), loadNewer: vi.fn() }));
vi.mock('./chat-search-api', () => search);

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

  it('an earlier page that ends after the thread was read again is dropped', async () => {
    await state().readAgain('c');
    const slow = later<CoachMessageRow[]>();
    api.loadEarlier.mockReturnValueOnce(slow.promise);
    const page = state().loadEarlier('c');
    await state().readAgain('c');
    slow.finish([row(6), row(5), row(4)]);
    expect(await page).toEqual([]);
    expect(ids()).toEqual([6, 7, 8]);
    await flush();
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

describe('useCoachThread: opened at one message (search, Show in chat)', () => {
  // The pretend server's "around": one message each side.
  beforeEach(() => {
    search.loadAround.mockReset().mockImplementation((_chat: unknown, id: string) => {
      const list = newestFirst();
      const at = list.findIndex((r) => r.id === id);
      if (at < 0 || list[at]?.deleted_at) return Promise.resolve(null);
      return Promise.resolve({ rows: list.slice(Math.max(0, at - 1), at + 2), olderMore: at + 2 < list.length, newerMore: at - 1 > 0 });
    });
    search.loadNewer.mockReset().mockImplementation((_chat: unknown, after: string) => {
      const next = newestFirst().reverse().filter((r) => Date.parse(r.created_at) > Date.parse(after));
      return Promise.resolve({ rows: next.slice(0, 2), more: next.length > 2 });
    });
  });

  it('holds the messages around it, with older and newer still to come', async () => {
    await state().readAgain('c');
    expect((await state().jumpTo('c', row(4).id)).found).toBe(true);
    expect(search.loadAround).toHaveBeenCalledWith({ kind: 'coach', id: 'c' }, 'm04', 'cols');
    expect(ids()).toEqual([3, 4, 5]);
    expect(state().hasMore).toBe(true);
    expect(state().hasNewer).toBe(true);
  });

  it('still says the message was found when a read that started after the jump is shown first', async () => {
    await state().readAgain('c');
    const answer = { rows: [row(5), row(4), row(3)], olderMore: true, newerMore: true };
    let finish!: (v: typeof answer) => void;
    search.loadAround.mockImplementationOnce(() => new Promise((r) => (finish = r)));
    const jumping = state().jumpTo('c', row(4).id);
    await state().readAgain('c');
    finish(answer);
    expect((await jumping).found).toBe(true);
    expect(ids()).toEqual([3, 4, 5]);
  });

  it('a message heard live while away is not added below the gap; an edit of a held one is', async () => {
    await state().jumpTo('c', row(4).id);
    rows = [...rows, row(9)];
    state().live(toCoachMessage(row(9)));
    expect(ids()).toEqual([3, 4, 5]);
    state().live(toCoachMessage({ ...row(5), body: 'edited', edited_at: stamp(40) }));
    expect(held(5)?.body).toBe('edited');
  });

  it('reading again while away reads around the same message', async () => {
    await state().jumpTo('c', row(4).id);
    change(3, deleted);
    await state().readAgain('c');
    expect(ids()).toEqual([3, 4, 5]);
    expect(held(3)?.removed).toBe(true);
    expect(state().hasNewer).toBe(true);
  });

  it('Show newer reads on to the latest, then it is an ordinary chat again', async () => {
    await state().jumpTo('c', row(4).id);
    await state().loadNewer('c');
    expect(ids()).toEqual([3, 4, 5, 6, 7]);
    expect(state().hasNewer).toBe(true);
    await state().loadNewer('c');
    expect(ids()).toEqual([3, 4, 5, 6, 7, 8]);
    expect(state().hasNewer).toBe(false);
    state().live(toCoachMessage(row(9)));
    expect(ids()).toEqual([3, 4, 5, 6, 7, 8, 9]);
  });

  it('keeps a message that arrives while the last newer page loads', async () => {
    await state().jumpTo('c', row(4).id);
    await state().loadNewer('c');
    const page = later<{ rows: CoachMessageRow[]; more: boolean }>();
    search.loadNewer.mockReturnValueOnce(page.promise);
    const going = state().loadNewer('c');
    state().live(toCoachMessage(row(9)));
    page.finish({ rows: [row(8)], more: false });
    await going;
    expect(ids()).toEqual([3, 4, 5, 6, 7, 8, 9]);
  });

  it('is not at the latest while the jump loads or newer messages are still to come', async () => {
    await state().readAgain('c');
    expect(state().awayFromLatest).toBe(false);
    const jumping = state().jumpTo('c', row(4).id);
    expect(state().awayFromLatest).toBe(true);
    await jumping;
    expect(state().awayFromLatest).toBe(true);
    await state().leaveAway('c');
    expect(state().awayFromLatest).toBe(false);
  });

  it('stays away when going back to the latest fails', async () => {
    await state().jumpTo('c', row(4).id);
    api.loadMessages.mockRejectedValueOnce(new Error('offline'));
    await expect(state().leaveAway('c')).rejects.toThrow('offline');
    expect(state().awayFromLatest).toBe(true);
    state().live(toCoachMessage(row(9)));
    expect(ids()).toEqual([3, 4, 5]);
  });

  it('a message gone since the search answers false and shows the latest', async () => {
    change(4, deleted);
    expect((await state().jumpTo('c', row(4).id)).found).toBe(false);
    expect(ids()).toEqual([6, 7, 8]);
    expect(state().hasNewer).toBe(false);
  });

  it('leaving the away state reads the latest again', async () => {
    await state().jumpTo('c', row(4).id);
    await state().leaveAway('c');
    expect(ids()).toEqual([6, 7, 8]);
    expect(state().hasNewer).toBe(false);
  });
});

describe('useCoachThread: a change to a message that is not held', () => {
  it('is signalled, so a quote of it is read again', async () => {
    await state().readAgain('c');
    state().live(toCoachMessage(row(8, { body: 'edited' })));
    expect(state().offPage).toBe(0);
    state().live(toCoachMessage(deleted(row(2))));
    expect(state().offPage).toBe(1);
  });
});
