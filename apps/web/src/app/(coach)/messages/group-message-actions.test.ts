import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const maybeSingle = vi.fn();
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ userId: 'u', workspaceId: 'w' }) }));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () => Promise.resolve({ rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle, eq: () => ({ maybeSingle }) }) }) }) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

import { deleteOwnGroupMessage, editGroupMessage, setGroupReaction } from './group-actions';

const M = '00000000-0000-4000-8000-000000000001';
const row = { id: M, body: 'hi' };

beforeEach(() => {
  rpc.mockReset();
  maybeSingle.mockReset();
});

describe('setGroupReaction', () => {
  it('sends the key, or null to take it off', async () => {
    rpc.mockResolvedValue({ error: null });
    maybeSingle.mockResolvedValue({ data: { reaction: 'fire', updated_at: '2026-12-26T10:00:00Z' } });
    await expect(setGroupReaction(M, 'fire')).resolves.toEqual({ ok: true, row: { reaction: 'fire', updatedAt: '2026-12-26T10:00:00Z' } });
    expect(rpc).toHaveBeenLastCalledWith('set_group_reaction', { p_message_id: M, p_reaction: 'fire' });
    await setGroupReaction(M, null);
    expect(rpc).toHaveBeenLastCalledWith('set_group_reaction', { p_message_id: M, p_reaction: null });
  });
  it('refuses a bad id or an unknown reaction without asking the database', async () => {
    await expect(setGroupReaction('x', 'fire')).resolves.toMatchObject({ ok: false, code: 'request_invalid' });
    await expect(setGroupReaction(M, 'poo' as never)).resolves.toMatchObject({ ok: false, code: 'request_invalid' });
    expect(rpc).not.toHaveBeenCalled();
  });
  it('names the hints the server gives', async () => {
    rpc.mockResolvedValue({ error: { code: '22023', hint: 'group_archived' } });
    await expect(setGroupReaction(M, 'fire')).resolves.toEqual({ ok: false, code: 'group_archived' });
    rpc.mockResolvedValue({ error: { code: '22023', hint: 'message_gone' } });
    await expect(setGroupReaction(M, 'fire')).resolves.toEqual({ ok: false, code: 'message_gone' });
  });
});

describe('editGroupMessage', () => {
  it('sends trimmed words and returns the stored row', async () => {
    rpc.mockResolvedValue({ error: null });
    maybeSingle.mockResolvedValue({ data: row });
    await expect(editGroupMessage(M, '  new words ')).resolves.toEqual({ ok: true, message: row });
    expect(rpc).toHaveBeenCalledWith('edit_group_message', { p_message_id: M, p_body: 'new words' });
  });
  it('refuses empty or too long words before the database', async () => {
    await expect(editGroupMessage(M, '   ')).resolves.toMatchObject({ code: 'message_empty' });
    await expect(editGroupMessage(M, 'x'.repeat(4001))).resolves.toMatchObject({ code: 'message_too_long' });
    expect(rpc).not.toHaveBeenCalled();
  });
  it('maps edit_too_late and message_gone', async () => {
    rpc.mockResolvedValue({ error: { code: '22023', hint: 'edit_too_late' } });
    await expect(editGroupMessage(M, 'a')).resolves.toEqual({ ok: false, code: 'message_edit_too_late' });
    rpc.mockResolvedValue({ error: { code: '22023', hint: 'message_gone' } });
    await expect(editGroupMessage(M, 'a')).resolves.toEqual({ ok: false, code: 'message_gone' });
  });
  it('falls back to the edit failure for anything else', async () => {
    rpc.mockResolvedValue({ error: { code: 'XX000', message: 'boom' } });
    await expect(editGroupMessage(M, 'a')).resolves.toEqual({ ok: false, code: 'message_edit_failed' });
  });
});

describe('deleteOwnGroupMessage', () => {
  it('returns the emptied row', async () => {
    rpc.mockResolvedValue({ error: null });
    maybeSingle.mockResolvedValue({ data: row });
    await expect(deleteOwnGroupMessage(M)).resolves.toEqual({ ok: true, message: row });
    expect(rpc).toHaveBeenCalledWith('delete_own_group_message', { p_message_id: M });
  });
  it('maps a coach-removed message to message_gone and other failures to the delete failure', async () => {
    rpc.mockResolvedValue({ error: { code: '22023', hint: 'message_gone' } });
    await expect(deleteOwnGroupMessage(M)).resolves.toEqual({ ok: false, code: 'message_gone' });
    rpc.mockResolvedValue({ error: { code: '22023', hint: 'delete_too_late' } });
    await expect(deleteOwnGroupMessage(M)).resolves.toEqual({ ok: false, code: 'message_delete_too_late' });
    rpc.mockResolvedValue({ error: { code: 'XX000' } });
    await expect(deleteOwnGroupMessage(M)).resolves.toEqual({ ok: false, code: 'message_delete_failed' });
  });
});

describe('a save whose read-back fails', () => {
  it('a reaction keeps `row` out on a read error, but says null when no row is stored', async () => {
    rpc.mockResolvedValue({ error: null });
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(setGroupReaction(M, 'fire')).resolves.toEqual({ ok: true });
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(setGroupReaction(M, null)).resolves.toEqual({ ok: true, row: null });
  });
  it('an edit and a delete stay saved, with no message', async () => {
    rpc.mockResolvedValue({ error: null });
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(editGroupMessage(M, 'words')).resolves.toEqual({ ok: true });
    await expect(deleteOwnGroupMessage(M)).resolves.toEqual({ ok: true });
  });
});
