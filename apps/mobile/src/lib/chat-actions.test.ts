import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: db }));
const access = vi.hoisted(() => ({ confirmPaused: vi.fn(), reportPausedRefusal: vi.fn() }));
vi.mock('./access-check', () => ({ confirmPaused: access.confirmPaused }));
vi.mock('./access', async (orig) => ({ ...(await orig<typeof import('./access')>()), reportPausedRefusal: access.reportPausedRefusal }));

import { ChatActionError, deleteOwnMessage, editMessage, setReaction, toActionError } from './chat-actions';

beforeEach(() => {
  db.rpc.mockReset().mockResolvedValue({ error: null });
  access.confirmPaused.mockReset().mockResolvedValue(false);
  access.reportPausedRefusal.mockReset();
});

const why = async (p: Promise<void>) => p.then(() => null, (e: unknown) => (e instanceof ChatActionError ? e.why : `not a ChatActionError: ${String(e)}`));

describe('the database functions called', () => {
  it('reacting: one function per chat; null takes the reaction off', async () => {
    await setReaction('group', 'm1', 'fire');
    await setReaction('private', 'm2', null);
    expect(db.rpc.mock.calls).toEqual([
      ['set_group_reaction', { p_message_id: 'm1', p_reaction: 'fire' }],
      ['set_message_reaction', { p_message_id: 'm2', p_reaction: null }],
    ]);
  });

  it('editing sends the words without spaces around them', async () => {
    await editMessage('group', 'm1', '  I’ll bring the bands and a mat \n');
    await editMessage('private', 'm2', 'Same time?');
    expect(db.rpc.mock.calls).toEqual([
      ['edit_group_message', { p_message_id: 'm1', p_body: 'I’ll bring the bands and a mat' }],
      ['edit_message', { p_message_id: 'm2', p_body: 'Same time?' }],
    ]);
  });

  it('deleting: the group function, and the private one named in the plan (PR 6)', async () => {
    await deleteOwnMessage('group', 'm1');
    await deleteOwnMessage('private', 'm2');
    expect(db.rpc.mock.calls).toEqual([
      ['delete_own_group_message', { p_message_id: 'm1' }],
      ['delete_own_message', { p_message_id: 'm2' }],
    ]);
  });
});

describe('a failed action says why', () => {
  it('no connection, as an answer or as a thrown request', async () => {
    db.rpc.mockResolvedValueOnce({ error: { message: 'TypeError: Network request failed', code: '' } });
    expect(await why(setReaction('group', 'm', 'fire'))).toBe('offline');
    db.rpc.mockRejectedValueOnce(new TypeError('Network request failed'));
    expect(await why(deleteOwnMessage('group', 'm'))).toBe('offline');
  });

  it('the 15 minutes are over', async () => {
    db.rpc.mockResolvedValueOnce({ error: { code: '22023', message: 'Too late to edit', hint: 'edit_too_late' } });
    const e = await editMessage('group', 'm', 'x').catch((x: unknown) => x);
    expect(e).toMatchObject({ why: 'too_late', message: "The 15 minutes to edit are over, so this can't be saved." });
  });

  it('the 2 days to delete are over: the plain line, never the server\'s words', async () => {
    db.rpc.mockResolvedValueOnce({ error: { code: '22023', message: 'The 2 days to delete are over', hint: 'delete_too_late' } });
    const e = await deleteOwnMessage('private', 'm').catch((x: unknown) => x);
    expect(e).toMatchObject({ why: 'too_late', message: 'Messages can only be deleted for 2 days after sending, so this one stays.' });
  });

  it('the message was deleted or removed meanwhile: only the database saying so counts', async () => {
    db.rpc.mockResolvedValueOnce({ error: { code: '22023', message: 'That message was deleted', hint: 'message_gone' } });
    expect(await why(editMessage('group', 'm', 'x'))).toBe('gone');
    db.rpc.mockResolvedValueOnce({ error: { code: '42501', message: 'Not allowed', hint: 'message_gone' }, status: 403 });
    expect(await why(setReaction('private', 'm', 'heart'))).toBe('gone');
  });

  it('a sign-in that could not be refreshed (401, with "not allowed") is read like no connection, never as "removed"', async () => {
    db.rpc.mockResolvedValueOnce({ error: { code: '42501', message: 'permission denied for function edit_group_message' }, status: 401 });
    expect(await why(editMessage('group', 'm', 'x'))).toBe('offline');
    db.rpc.mockResolvedValueOnce({ error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 });
    expect(await why(deleteOwnMessage('private', 'm'))).toBe('offline');
    expect(access.confirmPaused).not.toHaveBeenCalled();
  });

  it('"not allowed" with no reason (I left, was removed, or blocked the sender): not allowed, with the action\'s own words', async () => {
    db.rpc.mockResolvedValueOnce({ error: { code: '42501', message: 'Not allowed' }, status: 403 });
    const e = await editMessage('group', 'm', 'x').catch((x: unknown) => x);
    expect(e).toMatchObject({ why: 'denied', message: "Couldn't save your change. Check your connection and try again." });
    // The refusal does not say why: the server is asked whether the account is paused, as sending does.
    expect(access.confirmPaused).toHaveBeenCalledTimes(1);
  });

  it('a paused account: the paused screen is told, and the words are the paused ones', async () => {
    db.rpc.mockResolvedValueOnce({ error: { code: 'PT429', message: 'client_paused' }, status: 429 });
    const said = await setReaction('group', 'm', 'fire').catch((x: unknown) => x);
    expect(said).toMatchObject({ why: 'denied', message: 'Your coach has paused your account. Please contact your coach to continue.' });
    expect(access.reportPausedRefusal).toHaveBeenCalledTimes(1);
    expect(access.confirmPaused).not.toHaveBeenCalled();

    // Refused without a reason, and the server then says the account is paused.
    access.confirmPaused.mockResolvedValueOnce(true);
    db.rpc.mockResolvedValueOnce({ error: { code: '42501', message: 'Not allowed' }, status: 403 });
    const asked = await editMessage('private', 'm', 'x').catch((x: unknown) => x);
    expect(asked).toMatchObject({ why: 'denied', message: 'Your coach has paused your account. Please contact your coach to continue.' });
  });

  it('a check for "paused" that itself fails changes nothing: still not allowed', async () => {
    access.confirmPaused.mockRejectedValueOnce(new Error('boom'));
    db.rpc.mockResolvedValueOnce({ error: { code: '42501', message: 'Not allowed' }, status: 403 });
    expect(await why(deleteOwnMessage('group', 'm'))).toBe('denied');
  });

  it('the group was archived meanwhile', async () => {
    db.rpc.mockResolvedValueOnce({ error: { code: '22023', message: 'This group is archived', hint: 'group_archived' } });
    expect(await why(setReaction('group', 'm', 'heart'))).toBe('archived');
  });

  it('going too fast: the app\'s own words, never the server\'s', () => {
    const e = toActionError({ code: 'PT429', message: 'rate_limited', details: 'Too many edits right now. Try again in a minute.', hint: 'Wait a minute and try again.' }, 'message_edit_failed');
    expect(e.why).toBe('refused');
    expect(e.message).not.toContain('Too many edits');
  });

  it('anything else is refused with the action\'s own words', () => {
    expect(toActionError({ code: 'XX000', message: 'boom' }, 'message_delete_failed')).toMatchObject({
      why: 'refused',
      message: "Couldn't delete the message. Check your connection and try again.",
    });
  });
});
