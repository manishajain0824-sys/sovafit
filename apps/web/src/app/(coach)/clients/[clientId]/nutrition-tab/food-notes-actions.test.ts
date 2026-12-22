import { describe, expect, it, vi } from 'vitest';

const rpc = vi.fn(() => Promise.resolve({ error: null }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'w1' }) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc }) }));
const { markFoodNotesSeen } = await import('./food-notes-actions');

const CLIENT = '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f';

describe('markFoodNotesSeen', () => {
  it('passes the notes version the coach saw, so a later client edit stays unseen', async () => {
    await markFoodNotesSeen(CLIENT, '2026-12-01T10:00:00Z');
    expect(rpc).toHaveBeenCalledWith('mark_food_notes_seen', { p_workspace_id: 'w1', p_client_id: CLIENT, p_updated_at: '2026-12-01T10:00:00Z' });
  });
  it('sends no version (the SQL default null) when none is given', async () => {
    await markFoodNotesSeen(CLIENT);
    expect(rpc).toHaveBeenLastCalledWith('mark_food_notes_seen', { p_workspace_id: 'w1', p_client_id: CLIENT, p_updated_at: undefined });
  });
});
