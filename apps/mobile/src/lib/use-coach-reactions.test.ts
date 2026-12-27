import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real useCoachReactions, rendered with the fake hook runtime: the private chat's reactions are read and heard
// only while the chat is on screen, and an older read never overwrites a newer one.
vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
const api = vi.hoisted(() => ({ loadMessageReactions: vi.fn() }));
vi.mock('./messages-api', () => api);
type Handlers = { onChange: (table: string, row: Record<string, unknown>, event: string) => void; onReady?: () => void };
const live = vi.hoisted(() => ({ joins: [] as { name: string; specs: unknown; handlers: Handlers; left: boolean }[] }));
vi.mock('./realtime', () => ({
  subscribeChanges: (name: string, specs: unknown, handlers: Handlers) => {
    const join = { name, specs, handlers, left: false };
    live.joins.push(join);
    return () => void (join.left = true);
  },
}));

const { mount, unmount } = await import('./fake-hooks');
const { useCoachReactions } = await import('./use-coach-reactions');
type State = ReturnType<typeof useCoachReactions>;

const reaction = (message_id: string, user_id: string, r: string | null, at = '2026-12-26T10:09:00Z') => ({ message_id, user_id, reaction: r, updated_at: at });
const flush = () => new Promise((r) => setTimeout(r, 0));
const later = <T,>() => {
  let finish!: (v: T) => void;
  const promise = new Promise<T>((r) => (finish = r));
  return { promise, finish };
};

const props = { conversationId: 'c1' as string | null, viewing: false, messages: [{ id: '1' }, { id: '2' }] };
let view: ReturnType<typeof mount>;
const state = () => view.result() as State;
const who = (id: string) => (state().reactions[id] ?? []).filter((r) => r.reaction !== null).map((r) => `${r.userId}:${r.reaction}`);
const show = (over: Partial<typeof props>) => {
  Object.assign(props, over);
  view.rerender();
};

beforeEach(() => {
  Object.assign(props, { conversationId: 'c1', viewing: false, messages: [{ id: '1' }, { id: '2' }] });
  live.joins = [];
  api.loadMessageReactions.mockReset().mockResolvedValue([]);
  view = mount(() => useCoachReactions(props.conversationId, props.viewing, props.messages));
});
afterEach(() => unmount());

describe('useCoachReactions', () => {
  it('reads and hears nothing while the chat is not on screen (the provider lives for the unread badge)', async () => {
    state().syncReactions(['3']);
    await flush();
    expect(api.loadMessageReactions).not.toHaveBeenCalled();
    expect(live.joins).toHaveLength(0);
  });

  it('on screen: reads the reactions of every message held and joins one listener for this conversation', async () => {
    api.loadMessageReactions.mockResolvedValue([reaction('1', 'coach', 'muscle')]);
    show({ viewing: true });
    await flush();
    expect(api.loadMessageReactions).toHaveBeenCalledWith(['1', '2']);
    expect(who('1')).toEqual(['coach:muscle']);
    expect(live.joins).toHaveLength(1);
    expect(live.joins[0]).toMatchObject({
      name: 'thread-reactions-c1',
      specs: [{ table: 'message_reactions', filter: 'conversation_id=eq.c1', events: ['INSERT', 'UPDATE'] }],
    });
  });

  it('a live reaction shows, a changed one replaces it, and one taken off (null) goes', async () => {
    show({ viewing: true });
    await flush();
    const { onChange } = live.joins[0].handlers;
    onChange('message_reactions', reaction('2', 'coach', 'clap', '2026-12-26T10:10:00Z'), 'INSERT');
    expect(who('2')).toEqual(['coach:clap']);
    onChange('message_reactions', reaction('2', 'coach', 'fire', '2026-12-26T10:11:00Z'), 'UPDATE');
    expect(who('2')).toEqual(['coach:fire']);
    onChange('message_reactions', reaction('2', 'coach', null, '2026-12-26T10:12:00Z'), 'UPDATE');
    expect(who('2')).toEqual([]);
    // A row that is not a reaction row is ignored.
    onChange('message_reactions', { id: 'x' }, 'UPDATE');
    expect(who('2')).toEqual([]);
  });

  it('joined again after a drop: reads again, for what was missed', async () => {
    show({ viewing: true });
    await flush();
    api.loadMessageReactions.mockClear().mockResolvedValue([reaction('2', 'coach', 'heart')]);
    live.joins[0].handlers.onReady?.();
    await flush();
    expect(api.loadMessageReactions).toHaveBeenCalledWith(['1', '2']);
    expect(who('2')).toEqual(['coach:heart']);
  });

  it('a read of the thread asks for the messages it has just returned too, each once', async () => {
    show({ viewing: true });
    await flush();
    api.loadMessageReactions.mockClear();
    state().syncReactions(['2', '3']);
    await flush();
    expect(api.loadMessageReactions).toHaveBeenCalledWith(['1', '2', '3']);
  });

  it('an older read that ends after a newer one is dropped', async () => {
    const slow = later<object[]>();
    api.loadMessageReactions.mockReturnValueOnce(slow.promise);
    show({ viewing: true });
    api.loadMessageReactions.mockResolvedValueOnce([reaction('1', 'coach', 'fire', '2026-12-26T10:20:00Z')]);
    state().syncReactions();
    await flush();
    expect(who('1')).toEqual(['coach:fire']);
    slow.finish([]);
    await flush();
    expect(who('1')).toEqual(['coach:fire']);
  });

  it('a newer read that fails does not throw away an older one that worked', async () => {
    show({ viewing: true });
    await flush();
    const slow = later<object[]>();
    api.loadMessageReactions.mockReturnValueOnce(slow.promise);
    state().syncReactions();
    api.loadMessageReactions.mockResolvedValueOnce(null);
    state().syncReactions();
    await flush();
    slow.finish([reaction('1', 'coach', 'fire')]);
    await flush();
    expect(who('1')).toEqual(['coach:fire']);
  });

  it('a failed read keeps the pills shown', async () => {
    api.loadMessageReactions.mockResolvedValue([reaction('1', 'coach', 'muscle')]);
    show({ viewing: true });
    await flush();
    api.loadMessageReactions.mockResolvedValue(null);
    state().syncReactions();
    await flush();
    expect(who('1')).toEqual(['coach:muscle']);
    api.loadMessageReactions.mockRejectedValue(new Error('offline'));
    state().syncReactions();
    await flush();
    expect(who('1')).toEqual(['coach:muscle']);
  });

  it('leaving the chat leaves the listener; nothing is read after that', async () => {
    show({ viewing: true });
    await flush();
    show({ viewing: false });
    expect(live.joins[0].left).toBe(true);
    api.loadMessageReactions.mockClear();
    state().syncReactions(['9']);
    await flush();
    expect(api.loadMessageReactions).not.toHaveBeenCalled();
  });

  it('no conversation (no coach, or first launch offline): nothing is joined', async () => {
    show({ conversationId: null, viewing: true });
    await flush();
    expect(live.joins).toHaveLength(0);
  });
});
