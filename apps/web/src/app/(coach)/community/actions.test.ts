import { beforeEach, describe, expect, it, vi } from 'vitest';

const insert = vi.fn();
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ userId: 'u', workspaceId: 'w' }) }));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () => Promise.resolve({ from: () => ({ insert }) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/analytics/server', () => ({ reportServerError: () => {} }));

import { setReaction } from './actions';

const P = '00000000-0000-4000-8000-000000000001';

beforeEach(() => insert.mockReset());

describe('setReaction (add)', () => {
  it('adds the reaction', async () => {
    insert.mockResolvedValue({ error: null });
    await expect(setReaction({ postId: P }, 'fire', true)).resolves.toEqual({ ok: true });
    expect(insert).toHaveBeenCalledWith({ post_id: P, reaction: 'fire' });
  });

  it('treats a double click (already there) as done', async () => {
    insert.mockResolvedValue({ error: { code: '23505' } });
    await expect(setReaction({ postId: P }, 'fire', true)).resolves.toEqual({ ok: true });
  });

  it('says "going a bit fast" when the database rate limit refuses the add', async () => {
    insert.mockResolvedValue({ error: { code: 'PT429', message: 'rate_limited' } });
    await expect(setReaction({ postId: P }, 'fire', true)).resolves.toEqual({ ok: false, code: 'rate_limited' });
  });

  it('keeps the general failure for other errors', async () => {
    insert.mockResolvedValue({ error: { code: 'XX000', message: 'boom' } });
    await expect(setReaction({ commentId: P }, 'fire', true)).resolves.toEqual({ ok: false, code: 'reaction_add_failed' });
  });
});
