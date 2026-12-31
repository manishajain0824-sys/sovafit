import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
const maybeSingle = vi.fn();
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ userId: 'u', workspaceId: 'w' }) }));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () => Promise.resolve({ rpc, from: () => ({ select: () => ({ eq: () => ({ maybeSingle, eq: () => ({ maybeSingle }) }) }) }) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));

import { deleteOwnMessage, editMessage, setMessageReaction } from './actions';

const M = '00000000-0000-4000-8000-000000000001';
const row = { id: M, body: 'hi' };

beforeEach(() => {
  rpc.mockReset();
  maybeSingle.mockReset();
});

describe('setMessageReaction', () => {
  it('sends the key, or null to take it off', async () => {
    rpc.mockResolvedValue({ error: null });
    maybeSingle.mockResolvedValue({ data: { reaction: 'fire', updated_at: '2026-12-26T10:00:00Z' } });
    await expect(setMessageReaction(M, 'fire')).resolves.toEqual({ ok: true, row: { reaction: 'fire', updatedAt: '2026-12-26T10:00:00Z' } });
    expect(rpc).toHaveBeenLastCalledWith('set_message_reaction', { p_message_id: M, p_reaction: 'fire' });
    await setMessageReaction(M, null);
    expect(rpc).toHaveBeenLastCalledWith('set_message_reaction', { p_message_id: M, p_reaction: null });
  });
  it('refuses a bad id or an unknown reaction without asking the database', async () => {
    await expect(setMessageReaction('x', 'fire')).resolves.toMatchObject({ ok: false, code: 'request_invalid' });
    await expect(setMessageReaction(M, 'poo' as never)).resolves.toMatchObject({ ok: false, code: 'request_invalid' });
    expect(rpc).not.toHaveBeenCalled();
  });
  it('names the hints the server gives', async () => {
    rpc.mockResolvedValue({ error: { code: 'PT429', hint: 'client_paused', message: 'client_paused' } });
    await expect(setMessageReaction(M, 'fire')).resolves.toEqual({ ok: false, code: 'client_paused' });
    rpc.mockResolvedValue({ error: { code: 'PT429', message: 'rate_limited' } });
    await expect(setMessageReaction(M, 'fire')).resolves.toEqual({ ok: false, code: 'rate_limited' });
    // A past client's chat.
    rpc.mockResolvedValue({ error: { code: '42501' } });
    await expect(setMessageReaction(M, 'fire')).resolves.toEqual({ ok: false, code: 'message_not_client' });
    rpc.mockResolvedValue({ error: { code: '22023', hint: 'message_gone' } });
    await expect(setMessageReaction(M, 'fire')).resolves.toEqual({ ok: false, code: 'message_gone' });
  });
});

describe('editMessage', () => {
  it('sends trimmed words and returns the stored row', async () => {
    rpc.mockResolvedValue({ error: null });
    maybeSingle.mockResolvedValue({ data: row });
    await expect(editMessage(M, '  new words ')).resolves.toEqual({ ok: true, message: row });
    expect(rpc).toHaveBeenCalledWith('edit_message', { p_message_id: M, p_body: 'new words' });
  });
  it('refuses empty or too long words before the database', async () => {
    await expect(editMessage(M, '   ')).resolves.toMatchObject({ code: 'message_empty' });
    await expect(editMessage(M, 'x'.repeat(4001))).resolves.toMatchObject({ code: 'message_too_long' });
    expect(rpc).not.toHaveBeenCalled();
  });
  it('maps edit_too_late and message_gone', async () => {
    rpc.mockResolvedValue({ error: { code: '22023', hint: 'edit_too_late' } });
    await expect(editMessage(M, 'a')).resolves.toEqual({ ok: false, code: 'message_edit_too_late' });
    rpc.mockResolvedValue({ error: { code: '22023', hint: 'message_gone' } });
    await expect(editMessage(M, 'a')).resolves.toEqual({ ok: false, code: 'message_gone' });
  });
  it('falls back to the edit failure for anything else', async () => {
    rpc.mockResolvedValue({ error: { code: 'XX000', message: 'boom' } });
    await expect(editMessage(M, 'a')).resolves.toEqual({ ok: false, code: 'message_edit_failed' });
  });
});

describe('deleteOwnMessage', () => {
  it('returns the emptied row', async () => {
    rpc.mockResolvedValue({ error: null });
    maybeSingle.mockResolvedValue({ data: row });
    await expect(deleteOwnMessage(M)).resolves.toEqual({ ok: true, message: row });
    expect(rpc).toHaveBeenCalledWith('delete_own_message', { p_message_id: M });
  });
  it('says the delete failed for any refusal: it works in a paused or past client\'s chat, so that is never the reason', async () => {
    rpc.mockResolvedValue({ error: { code: '42501' } });
    await expect(deleteOwnMessage(M)).resolves.toEqual({ ok: false, code: 'message_delete_failed' });
    rpc.mockResolvedValue({ error: { code: 'XX000' } });
    await expect(deleteOwnMessage(M)).resolves.toEqual({ ok: false, code: 'message_delete_failed' });
  });
  it('says the 2 days to delete are over when the database refuses it for that', async () => {
    rpc.mockResolvedValue({ error: { code: '22023', hint: 'delete_too_late' } });
    await expect(deleteOwnMessage(M)).resolves.toEqual({ ok: false, code: 'message_delete_too_late' });
  });
});

describe('a save whose read-back fails', () => {
  it('a reaction keeps `row` out on a read error, but says null when no row is stored', async () => {
    rpc.mockResolvedValue({ error: null });
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(setMessageReaction(M, 'fire')).resolves.toEqual({ ok: true });
    maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(setMessageReaction(M, null)).resolves.toEqual({ ok: true, row: null });
  });
  it('an edit and a delete stay saved, with no message', async () => {
    rpc.mockResolvedValue({ error: null });
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'boom' } });
    await expect(editMessage(M, 'words')).resolves.toEqual({ ok: true });
    await expect(deleteOwnMessage(M)).resolves.toEqual({ ok: true });
  });
});
