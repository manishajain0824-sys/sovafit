import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./error-reporting', () => ({ reportError: vi.fn() }));

// The database's per-user limits (messages, community posts, comments, reports) raise PT429 (HTTP 429), P0429 or rate_limited.
const { result } = vi.hoisted(() => ({ result: { error: null as { code?: string; message: string } | null } }));
vi.mock('./outbox-files', () => ({ photoUri: (v: string) => v }));
vi.mock('./realtime', () => ({ subscribeChanges: () => undefined }));
vi.mock('./supabase', () => {
  const chain = () => {
    const q: Record<string, unknown> = {};
    for (const m of ['insert', 'select', 'eq', 'delete', 'is']) q[m] = () => q;
    q.single = () => Promise.resolve({ data: null, error: result.error });
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: result.error }).then(ok);
    return q;
  };
  return {
    supabase: {
      from: () => chain(),
      rpc: () => Promise.resolve({ data: null, error: result.error }),
      auth: {
        getSession: () => Promise.resolve({ data: { session: { user: { id: 'u1' } } } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      },
      storage: { from: () => ({ upload: () => Promise.resolve({ error: null }), remove: () => Promise.resolve({}) }) },
    },
  };
});

import { addComment, createPost, report } from './community-api';
import { insertMessage } from './messages-api';

const FAST = "You're going a bit fast. Try again in a minute.";

beforeEach(() => {
  result.error = null;
});

describe('rate limits show "a bit fast"', () => {
  it('community comment, report and post', async () => {
    result.error = { code: 'P0429', message: 'rate_limited' };
    await expect(addComment('p1', 'hi')).rejects.toThrow(FAST);
    await expect(report({ postId: 'p1' }, 'spam')).rejects.toThrow(FAST);
    await expect(
      createPost({ postId: 'p1', community: { id: 'c1', workspaceId: 'w1' }, body: 'x', card: null, photos: [] } as unknown as Parameters<typeof createPost>[0]),
    ).rejects.toThrow(FAST);
  });

  it('other refusals keep their own wording', async () => {
    result.error = { code: '42501', message: 'permission denied' };
    await expect(addComment('p1', 'hi')).rejects.toThrow('Couldn’t add the comment.');
  });

  it('a message: refused with the friendly text (Retry sends it later)', async () => {
    result.error = { code: 'PT429', message: 'too many requests' };
    await expect(insertMessage({ client_msg_id: 'm1' } as Parameters<typeof insertMessage>[0], 'u1')).rejects.toMatchObject({ kind: 'refused', message: FAST });
  });
});
