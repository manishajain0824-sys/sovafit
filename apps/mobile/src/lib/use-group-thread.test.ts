import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real useGroupThread, rendered with the fake hook runtime (review of chat actions PR 4): a page of earlier
// messages that arrives late must never undo a delete or bring a blocked person back.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
vi.mock('./use-focus-effect', async () => {
  const { hooks } = await import('./fake-hooks');
  return { useFocusEffect: (cb: () => void) => hooks.useEffect(cb, [cb]) };
});
vi.mock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) } }));
const api = vi.hoisted(() => ({
  GROUP_PAGE_SIZE: 2,
  loadGroup: vi.fn(),
  loadGroupMessages: vi.fn(),
  loadGroupMessage: vi.fn(),
  loadGroupReactions: vi.fn(),
  markGroupRead: vi.fn(() => Promise.resolve()),
}));
vi.mock('./groups-api', () => ({ ...api, GROUP_COLUMNS: 'cols' }));
const act = vi.hoisted(() => ({ setReaction: vi.fn(), editMessage: vi.fn(), deleteOwnMessage: vi.fn() }));
vi.mock('./chat-actions', () => act);
type Live = { onChange: (table: string, row: Record<string, unknown>, event: string) => void };
const live = vi.hoisted(() => ({ handlers: null as Live | null }));
vi.mock('./realtime', () => ({
  subscribeChanges: (_name: string, _specs: unknown, handlers: Live) => {
    live.handlers = handlers;
    return () => undefined;
  },
}));
const rules = vi.hoisted(() => ({ shouldMarkRead: vi.fn(() => false) }));
vi.mock('./read-rules', () => rules);
const search = vi.hoisted(() => ({ loadAround: vi.fn(), loadNewer: vi.fn() }));
vi.mock('./chat-search-api', () => search);
type Sent = (id: string, message: unknown) => void;
const sent = vi.hoisted(() => ({ listener: null as Sent | null }));
const groups = vi.hoisted(() => ({ me: 'me', onSent: (l: Sent) => ((sent.listener = l), () => undefined), refresh: () => Promise.resolve() }));
vi.mock('./use-groups', () => ({ useGroups: () => groups }));

const { mount, unmount } = await import('./fake-hooks');
const { useGroupThread } = await import('./use-group-thread');
type State = ReturnType<typeof useGroupThread>;

const GROUP = { id: 'g1', name: 'Morning crew', iconPath: null, archived: false, mutedUntil: null, lastReadAt: null, members: [] };
const row = (id: string, over: object = {}) => ({
  id,
  sender_id: 'a',
  body: `words ${id}`,
  image_paths: [],
  client_msg_id: `c${id}`,
  created_at: `2026-12-26T10:0${id}:00Z`,
  edited_at: null,
  deleted_at: null,
  deleted_by: null,
  images_expired_at: null,
  ...over,
});
const reaction = (message_id: string, user_id: string, r: string | null) => ({ message_id, user_id, reaction: r, updated_at: '2026-12-26T10:09:00Z' });
const flush = () => new Promise((r) => setTimeout(r, 0));
const later = <T,>() => {
  let finish!: (v: T) => void;
  const promise = new Promise<T>((r) => (finish = r));
  return { promise, finish };
};

let view: ReturnType<typeof mount>;
const state = () => view.result() as State;
const ids = () => state().messages.map((m) => m.id);

beforeEach(() => {
  api.loadGroup.mockReset().mockResolvedValue(GROUP);
  api.loadGroupMessages.mockReset();
  api.loadGroupReactions.mockReset().mockResolvedValue([]);
});
afterEach(() => unmount());

async function open(latest: object[]) {
  api.loadGroupMessages.mockResolvedValueOnce(latest);
  view = mount(() => useGroupThread('g1'));
  await flush();
}

describe('useGroupThread: earlier messages that arrive late', () => {
  it('a delete that lands while the earlier page loads is kept: the page does not put the words back', async () => {
    await open([row('3'), row('2')]);
    expect(ids()).toEqual(['2', '3']);
    const page = later<object[]>();
    api.loadGroupMessages.mockReturnValueOnce(page.promise);
    const going = state().loadEarlier();
    // Message 1 is not on screen yet when its sender deletes it.
    live.handlers?.onChange('group_messages', row('1', { body: '', deleted_at: '2026-12-26T10:08:00Z', deleted_by: 'a' }), 'UPDATE');
    expect(ids()).toEqual(['2', '3']);
    page.finish([row('2'), row('1')]);
    await going;
    await flush();
    expect(ids()).toEqual(['1', '2', '3']);
    expect(state().messages[0]).toMatchObject({ id: '1', body: '', deleted: 'sender', removed: true });
  });

  it('a page asked for before a block (or my removal) and arriving after it is dropped: rows, "more" and reactions', async () => {
    await open([row('3'), row('2', { sender_id: 'b' })]);
    const page = later<object[]>();
    api.loadGroupMessages.mockReturnValueOnce(page.promise);
    const going = state().loadEarlier();
    // I block b; the thread is read again and comes back without b's messages.
    api.loadGroupMessages.mockResolvedValueOnce([row('4'), row('3')]);
    state().refresh();
    await flush();
    expect(ids()).toEqual(['3', '4']);
    expect(state().hasMore).toBe(true);
    api.loadGroupReactions.mockClear();
    // The page asked for before the block: b's message, and short (it would say "no more").
    page.finish([row('1', { sender_id: 'b' })]);
    await going;
    await flush();
    expect(ids()).toEqual(['3', '4']);
    expect(state().hasMore).toBe(true);
    expect(api.loadGroupReactions).not.toHaveBeenCalled();
  });

  it('with nothing in between, the earlier page is added and its reactions are read', async () => {
    await open([row('3'), row('2')]);
    api.loadGroupMessages.mockResolvedValueOnce([row('2'), row('1')]);
    api.loadGroupReactions.mockClear();
    await state().loadEarlier();
    await flush();
    expect(ids()).toEqual(['1', '2', '3']);
    expect(api.loadGroupReactions).toHaveBeenCalledWith(['2', '1']);
  });
});

describe("useGroupThread: an earlier page's reactions read that ends late", () => {
  it('is dropped when the thread was read again meanwhile: it cannot bring back what the newer read no longer returns', async () => {
    await open([row('3'), row('2')]);
    api.loadGroupMessages.mockResolvedValueOnce([row('2'), row('1')]);
    const slow = later<object[]>();
    api.loadGroupReactions.mockReturnValueOnce(slow.promise);
    await state().loadEarlier();
    expect(ids()).toEqual(['1', '2', '3']);
    // I block b: the thread is read again, and its reactions come back without b's.
    api.loadGroupMessages.mockResolvedValueOnce([row('3'), row('2')]);
    api.loadGroupReactions.mockResolvedValueOnce([reaction('2', 'c', 'fire')]);
    state().refresh();
    await flush();
    expect(state().reactions['2']?.map((r) => r.userId)).toEqual(['c']);
    // The read asked for with the earlier page, before the block, ends only now.
    slow.finish([reaction('2', 'b', 'heart'), reaction('1', 'b', 'clap')]);
    await flush();
    expect(state().reactions['2']?.map((r) => r.userId)).toEqual(['c']);
    expect(state().reactions['1'] ?? []).toEqual([]);
  });

  it('is applied when nothing was read again in between', async () => {
    await open([row('3'), row('2')]);
    api.loadGroupMessages.mockResolvedValueOnce([row('2'), row('1')]);
    const slow = later<object[]>();
    api.loadGroupReactions.mockReturnValueOnce(slow.promise);
    await state().loadEarlier();
    slow.finish([reaction('1', 'b', 'clap')]);
    await flush();
    expect(state().reactions['1']?.map((r) => r.userId)).toEqual(['b']);
  });
});

describe('useGroupThread: reactions of someone I block', () => {
  it('go at once and stay gone when the read after the block fails', async () => {
    api.loadGroupReactions.mockResolvedValue([reaction('3', 'b', 'heart'), reaction('3', 'c', 'fire')]);
    await open([row('3'), row('2')]);
    live.handlers?.onChange('group_message_reactions', reaction('2', 'b', 'clap'), 'INSERT');
    expect(state().reactions['3']?.map((r) => r.userId)).toEqual(['b', 'c']);
    expect(state().reactions['2']?.map((r) => r.userId)).toEqual(['b']);
    state().dropReactionsOf('b');
    expect(state().reactions['3']?.map((r) => r.userId)).toEqual(['c']);
    expect(state().reactions['2'] ?? []).toEqual([]);
    // The read after the block fails (no signal): nothing of b comes back.
    api.loadGroupMessages.mockRejectedValueOnce(new Error('offline'));
    state().refresh();
    await flush();
    expect(state().reactions['3']?.map((r) => r.userId)).toEqual(['c']);
    // A later read that works, with a live change of b's from before the block still held: b stays gone.
    api.loadGroupMessages.mockResolvedValueOnce([row('3'), row('2')]);
    api.loadGroupReactions.mockResolvedValue([reaction('3', 'c', 'fire')]);
    state().refresh();
    await flush();
    expect(Object.values(state().reactions).flat().map((r) => r.userId)).toEqual(['c']);
  });
});

describe('useGroupThread: messages of someone I block', () => {
  it('go at once and stay gone when the read after the block fails', async () => {
    await open([row('3'), row('2', { sender_id: 'b' })]);
    live.handlers?.onChange('group_messages', row('4', { sender_id: 'b' }), 'INSERT');
    state().dropMessagesOf('b');
    expect(ids()).toEqual(['3']);
    expect(state().quoteChanges).toEqual([{ senderId: 'b' }]);
    expect(state().offPage).toBe(1);
    api.loadGroupMessages.mockRejectedValueOnce(new Error('offline'));
    state().refresh();
    await flush();
    expect(ids()).toEqual(['3']);
  });
});

describe('useGroupThread: a change to a message that is not held', () => {
  it('says which message and whether it was deleted', async () => {
    await open([row('3'), row('2')]);
    live.handlers?.onChange('group_messages', row('1', { body: '', deleted_at: '2026-12-26T10:08:00Z', deleted_by: 'a' }), 'UPDATE');
    expect(state().quoteChanges).toEqual([{ id: '1', deleted: true }]);
  });
});

describe('useGroupThread: opened at one message', () => {
  beforeEach(async () => {
    search.loadAround.mockReset().mockResolvedValue({ rows: [row('3'), row('2')], olderMore: true, newerMore: true });
    search.loadNewer.mockReset();
    api.markGroupRead.mockClear();
    rules.shouldMarkRead.mockReturnValue(true);
    await open([row('3'), row('2')]);
    api.markGroupRead.mockClear();
  });
  afterEach(() => void rules.shouldMarkRead.mockReturnValue(false));

  it('marks nothing read until the newest messages are on screen', async () => {
    search.loadAround.mockResolvedValue({ rows: [row('6'), row('5')], olderMore: true, newerMore: true });
    await state().jumpTo('5');
    await flush();
    expect(api.markGroupRead).not.toHaveBeenCalled();
    search.loadNewer.mockResolvedValueOnce({ rows: [row('7')], more: false });
    await state().loadNewer();
    await flush();
    expect(api.markGroupRead).toHaveBeenCalledTimes(1);
  });

  it('keeps a message that arrives while the last newer page loads', async () => {
    await state().jumpTo('2');
    const page = later<{ rows: object[]; more: boolean }>();
    search.loadNewer.mockReturnValueOnce(page.promise);
    const going = state().loadNewer();
    live.handlers?.onChange('group_messages', row('5'), 'INSERT');
    expect(ids()).toEqual(['2', '3']);
    page.finish({ rows: [row('4')], more: false });
    await going;
    await flush();
    expect(ids()).toEqual(['2', '3', '4', '5']);
  });

  it('keeps it when a block trims what arrived while that page loads', async () => {
    await state().jumpTo('2');
    live.handlers?.onChange('group_messages', row('5', { sender_id: 'b' }), 'INSERT');
    const page = later<{ rows: object[]; more: boolean }>();
    search.loadNewer.mockReturnValueOnce(page.promise);
    const going = state().loadNewer();
    state().dropMessagesOf('b');
    live.handlers?.onChange('group_messages', row('6'), 'INSERT');
    page.finish({ rows: [row('4')], more: false });
    await going;
    await flush();
    expect(ids()).toEqual(['2', '3', '4', '6']);
  });
});

describe('useGroupThread: my own actions (chat actions PR 9)', () => {
  it('a reaction shows at once, is sent for this group, and goes back when it is refused', async () => {
    api.loadGroupReactions.mockResolvedValue([]);
    await open([row('2'), row('1')]);
    const sent = later<void>();
    act.setReaction.mockReturnValueOnce(sent.promise);
    const done = state().reactTo('2', 'fire');
    expect(state().reactions['2']?.map((r) => [r.userId, r.reaction])).toEqual([['me', 'fire']]);
    await flush();
    expect(act.setReaction).toHaveBeenCalledWith('group', '2', 'fire');
    sent.finish();
    await done;
    expect(state().reactions['2']?.map((r) => r.reaction)).toEqual(['fire']);

    act.setReaction.mockRejectedValueOnce(new Error('archived'));
    await expect(state().reactTo('2', 'heart')).rejects.toThrow('archived');
    expect(state().reactions['2']?.map((r) => r.reaction)).toEqual(['fire']);
  });

  it('after an edit the stored message is shown, with its own "edited" time', async () => {
    api.loadGroupReactions.mockResolvedValue([]);
    await open([row('2', { sender_id: 'me' }), row('1')]);
    act.editMessage.mockResolvedValueOnce(undefined);
    api.loadGroupMessage.mockResolvedValueOnce(row('2', { sender_id: 'me', body: 'new words', edited_at: '2026-12-26T10:05:00Z' }));
    await state().editOwn('2', ' new words ');
    expect(act.editMessage).toHaveBeenCalledWith('group', '2', ' new words ');
    const m = state().messages.find((x) => x.id === '2');
    expect([m?.body, m?.editedAt]).toEqual(['new words', '2026-12-26T10:05:00Z']);
  });

  it('an edit that worked still shows when the message cannot be read back', async () => {
    api.loadGroupReactions.mockResolvedValue([]);
    await open([row('2', { sender_id: 'me' })]);
    act.editMessage.mockResolvedValueOnce(undefined);
    api.loadGroupMessage.mockRejectedValueOnce(new Error('offline'));
    await state().editOwn('2', 'new words');
    const m = state().messages.find((x) => x.id === '2');
    expect(m?.body).toBe('new words');
    expect(m?.editedAt).toBeTruthy();
  });

  it('a refused edit or delete changes nothing here', async () => {
    api.loadGroupReactions.mockResolvedValue([]);
    await open([row('2', { sender_id: 'me' })]);
    act.editMessage.mockRejectedValueOnce(new Error('too late'));
    await expect(state().editOwn('2', 'x')).rejects.toThrow('too late');
    act.deleteOwnMessage.mockRejectedValueOnce(new Error('offline'));
    await expect(state().deleteOwn('2')).rejects.toThrow('offline');
    expect(api.loadGroupMessage).not.toHaveBeenCalled();
    const m = state().messages.find((x) => x.id === '2');
    expect([m?.body, m?.removed ?? false, m?.editedAt ?? null]).toEqual(['words 2', false, null]);
  });

  it('my deleted message turns into the grey line, with no words and no photos left', async () => {
    api.loadGroupReactions.mockResolvedValue([]);
    await open([row('2', { sender_id: 'me', image_paths: ['p/1.jpg'] })]);
    act.deleteOwnMessage.mockResolvedValueOnce(undefined);
    api.loadGroupMessage.mockResolvedValueOnce(null);
    await state().deleteOwn('2');
    expect(act.deleteOwnMessage).toHaveBeenCalledWith('group', '2');
    const m = state().messages.find((x) => x.id === '2');
    expect([m?.body, m?.imagePaths, m?.removed, m?.deleted]).toEqual(['', [], true, 'sender']);
  });
});

describe('useGroupThread: opened at one message (search, Show in chat)', () => {
  beforeEach(() => {
    search.loadAround.mockReset();
    search.loadNewer.mockReset();
  });
  const toGroup = (id: string) => ({ id, senderId: 'a', body: `words ${id}`, imagePaths: [], clientMsgId: `c${id}`, createdAt: `2026-12-26T10:0${id}:00Z` });

  it('reads the messages around it in place of the latest, and says where it landed', async () => {
    await open([row('9'), row('8')]);
    search.loadAround.mockResolvedValueOnce({ rows: [row('4'), row('3'), row('2')], olderMore: true, newerMore: true });
    await state().jumpTo('3');
    await flush();
    expect(search.loadAround).toHaveBeenCalledWith({ kind: 'group', id: 'g1' }, '3', 'cols');
    expect(ids()).toEqual(['2', '3', '4']);
    expect(state().hasMore).toBe(true);
    expect(state().hasNewer).toBe(true);
    expect(state().landed).toMatchObject({ id: '3', found: true });
  });

  it('still says where it landed when the focus read starts just after the jump and replaces it', async () => {
    await open([row('9'), row('8')]);
    search.loadAround.mockResolvedValue({ rows: [row('4'), row('3'), row('2')], olderMore: true, newerMore: true });
    const jumping = state().jumpTo('3');
    state().refresh();
    await jumping;
    await flush();
    expect(ids()).toEqual(['2', '3', '4']);
    expect(state().landed).toMatchObject({ id: '3', found: true });
  });

  it('a new message heard live while away from the latest is not added below the gap', async () => {
    await open([row('9'), row('8')]);
    search.loadAround.mockResolvedValueOnce({ rows: [row('3'), row('2')], olderMore: false, newerMore: true });
    await state().jumpTo('3');
    await flush();
    live.handlers?.onChange('group_messages', row('7'), 'INSERT');
    expect(ids()).toEqual(['2', '3']);
  });

  it('Show newer adds the next page, and the last one ends the away state', async () => {
    await open([row('9'), row('8')]);
    search.loadAround.mockResolvedValueOnce({ rows: [row('3'), row('2')], olderMore: false, newerMore: true });
    await state().jumpTo('3');
    await flush();
    search.loadNewer.mockResolvedValueOnce({ rows: [row('4'), row('5')], more: false });
    await state().loadNewer();
    await flush();
    expect(search.loadNewer).toHaveBeenCalledWith({ kind: 'group', id: 'g1' }, '2026-12-26T10:03:00Z', 'cols');
    expect(ids()).toEqual(['2', '3', '4', '5']);
    expect(state().hasNewer).toBe(false);
    live.handlers?.onChange('group_messages', row('6'), 'INSERT');
    expect(ids()).toEqual(['2', '3', '4', '5', '6']);
  });

  it('reading the thread again while away reads around the same message, not the latest', async () => {
    await open([row('9'), row('8')]);
    search.loadAround.mockResolvedValueOnce({ rows: [row('3'), row('2')], olderMore: false, newerMore: true });
    await state().jumpTo('3');
    await flush();
    search.loadAround.mockResolvedValueOnce({ rows: [row('3')], olderMore: false, newerMore: true });
    state().refresh();
    await flush();
    expect(ids()).toEqual(['3']);
    expect(search.loadAround).toHaveBeenLastCalledWith({ kind: 'group', id: 'g1' }, '3', 'cols');
  });

  it('a message gone since the search: the latest messages instead, and it says so', async () => {
    await open([row('9'), row('8')]);
    search.loadAround.mockResolvedValueOnce(null);
    api.loadGroupMessages.mockResolvedValueOnce([row('9'), row('8')]);
    await state().jumpTo('3');
    await flush();
    expect(ids()).toEqual(['8', '9']);
    expect(state().hasNewer).toBe(false);
    expect(state().landed).toMatchObject({ id: '3', found: false });
  });

  it('my own message sent while away goes back to the latest', async () => {
    await open([row('9'), row('8')]);
    search.loadAround.mockResolvedValueOnce({ rows: [row('3'), row('2')], olderMore: false, newerMore: true });
    await state().jumpTo('3');
    await flush();
    api.loadGroupMessages.mockResolvedValueOnce([row('9'), row('8')]);
    sent.listener?.('g1', toGroup('9'));
    await flush();
    expect(ids()).toEqual(['8', '9']);
    expect(state().hasNewer).toBe(false);
  });
});

describe('a change to a message that is not held', () => {
  it('is signalled, so a quote of it is read again', async () => {
    api.loadGroup.mockResolvedValue(GROUP);
    api.loadGroupMessages.mockResolvedValue([row('2')]);
    api.loadGroupReactions.mockResolvedValue([]);
    view = mount(() => useGroupThread('g1'));
    await flush();
    const offPage = () => (view.result() as State).offPage;
    live.handlers?.onChange('group_messages', row('2', { body: 'edited' }), 'UPDATE');
    expect(offPage()).toBe(0);
    live.handlers?.onChange('group_messages', row('1', { deleted_at: '2026-12-26T10:05:00Z', deleted_by: 'a' }), 'UPDATE');
    expect(offPage()).toBe(1);
  });
});
