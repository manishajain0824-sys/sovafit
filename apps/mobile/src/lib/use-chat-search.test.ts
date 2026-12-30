import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
const api = vi.hoisted(() => ({ searchChat: vi.fn() }));
vi.mock('./chat-search-api', () => api);

const { mount, unmount } = await import('./fake-hooks');
const { useChatSearch } = await import('./use-chat-search');
type State = ReturnType<typeof useChatSearch>;

const row = (id: string) => ({ id, sender_id: 'u', body: `rack ${id}`, image_paths: [], created_at: '2026-12-30T10:00:00Z', deleted_at: null });
const flush = () => new Promise((r) => setTimeout(r, 5));
const later = <T,>() => {
  let finish!: (v: T) => void;
  const promise = new Promise<T>((r) => (finish = r));
  return { promise, finish };
};

let view: ReturnType<typeof mount>;
const state = () => view.result() as State;
const CHAT = { kind: 'group', id: 'g1' } as const;

beforeEach(() => {
  api.searchChat.mockReset();
  view = mount(() => useChatSearch(CHAT, 0));
});
afterEach(() => unmount());

describe('useChatSearch', () => {
  it('asks nothing for fewer than two letters', async () => {
    state().setQuery('r');
    await flush();
    expect(api.searchChat).not.toHaveBeenCalled();
    expect(state().status).toBe('idle');
  });

  it('shows the answer for the latest words only', async () => {
    const slow = later<object>();
    api.searchChat.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ rows: [row('2')], more: false });
    state().setQuery('ra');
    await flush();
    state().setQuery('rack');
    await flush();
    slow.finish({ rows: [row('1')], more: false });
    await flush();
    expect(state().term).toBe('rack');
    expect(state().rows.map((r) => r.id)).toEqual(['2']);
    expect(state().status).toBe('ready');
  });

  it('reads the next page after the rows held, without repeats', async () => {
    api.searchChat.mockResolvedValueOnce({ rows: [row('1'), row('2')], more: true }).mockResolvedValueOnce({ rows: [row('2'), row('3')], more: false });
    state().setQuery('rack');
    await flush();
    await state().loadMore();
    await flush();
    expect(api.searchChat).toHaveBeenLastCalledWith(CHAT, 'rack', 2);
    expect(state().rows.map((r) => r.id)).toEqual(['1', '2', '3']);
    expect(state().more).toBe(false);
  });

  it('says when the search could not be read', async () => {
    api.searchChat.mockRejectedValueOnce(new Error('offline'));
    state().setQuery('rack');
    await flush();
    expect(state().status).toBe('failed');
  });
});

describe('useChatSearch: back on the screen', () => {
  it('reads the same words again, so a message deleted or hidden since then leaves the results', async () => {
    api.searchChat.mockResolvedValueOnce({ rows: [row('1'), row('2')], more: false }).mockResolvedValueOnce({ rows: [row('2')], more: false });
    state().setQuery('rack');
    await flush();
    expect(state().rows.map((r) => r.id)).toEqual(['1', '2']);
    state().again();
    await flush();
    expect(api.searchChat).toHaveBeenLastCalledWith(CHAT, 'rack', 0);
    expect(state().rows.map((r) => r.id)).toEqual(['2']);
  });

  it('asks nothing when no words are typed', async () => {
    state().again();
    await flush();
    expect(api.searchChat).not.toHaveBeenCalled();
  });
});

describe('useChatSearch: before the chat is known', () => {
  it('asks nothing until the chat id is there', async () => {
    unmount();
    view = mount(() => useChatSearch({ kind: 'coach', id: '' }, 0));
    state().setQuery('rack');
    await flush();
    expect(api.searchChat).not.toHaveBeenCalled();
    expect(state().status).toBe('loading');
  });
});
