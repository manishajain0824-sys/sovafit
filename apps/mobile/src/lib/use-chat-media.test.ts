import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react', async (orig) => ({ ...(await orig<typeof import('react')>()), ...(await import('./fake-hooks')).hooks }));
const api = vi.hoisted(() => ({ loadChatMedia: vi.fn(), chatMediaCount: vi.fn() }));
vi.mock('./chat-search-api', () => api);

const { mount, unmount } = await import('./fake-hooks');
const { useChatMedia } = await import('./use-chat-media');
type State = ReturnType<typeof useChatMedia>;

const flush = () => new Promise((r) => setTimeout(r, 5));
const photoRow = { id: 'm1', sender_id: 'u', body: 'crew', created_at: '2026-12-30T10:00:00Z', image_paths: ['w/c/u/a.webp'], deleted_at: null };

beforeEach(() => {
  api.loadChatMedia.mockReset().mockResolvedValue({ rows: [photoRow], more: false });
  api.chatMediaCount.mockReset().mockResolvedValue({ count: 1, more: false });
});
afterEach(() => unmount());

describe('useChatMedia: before the chat is known', () => {
  it('asks nothing and keeps waiting (no "couldn’t load") while the chat id is not there yet', async () => {
    for (const chat of [null, { kind: 'coach', id: '' } as const]) {
      const view = mount(() => useChatMedia(chat, { count: true }));
      await flush();
      expect(api.loadChatMedia).not.toHaveBeenCalled();
      expect(api.chatMediaCount).not.toHaveBeenCalled();
      expect((view.result() as State).status).toBe('loading');
      unmount();
    }
  });

  it('reads the photos once the chat id is there', async () => {
    const view = mount(() => useChatMedia({ kind: 'coach', id: 'c1' }));
    await flush();
    expect(api.loadChatMedia).toHaveBeenCalledWith({ kind: 'coach', id: 'c1' }, null);
    expect((view.result() as State).status).toBe('ready');
    expect((view.result() as State).photos).toHaveLength(1);
  });
});
