import { describe, expect, it, vi } from 'vitest';
import { sendInviteAsAdmin } from './send-invite';

type Db = Parameters<typeof sendInviteAsAdmin>[0];
const INVITE = { workspaceId: 'w1', email: ' Sam@X.Test ', firstName: ' Sam ', lastName: ' Lee ' };
const db = (reply: { data?: unknown; error?: unknown }) => {
  const invoke = vi.fn(() => Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null }));
  return { client: { functions: { invoke } } as unknown as Db, invoke };
};
const result = (status: string, message?: string) => ({ data: { results: [{ email: 'sam@x.test', status, ...(message ? { message } : {}) }] } });
const TRY_AGAIN = { ok: false, error: "Couldn't send the invite. Please try again." };

describe('sendInviteAsAdmin', () => {
  it('sends the same body as the coach site: lower-cased email, trimmed names', async () => {
    const d = db(result('sent'));
    await sendInviteAsAdmin(d.client, INVITE, 'Sent.');
    expect(d.invoke).toHaveBeenCalledWith('send-invite', {
      body: { workspaceId: 'w1', invites: [{ email: 'sam@x.test', firstName: 'Sam', lastName: 'Lee' }] },
    });
  });

  it('falls back to the start of the email when there is no first name', async () => {
    const d = db(result('sent'));
    await sendInviteAsAdmin(d.client, { ...INVITE, email: 'Sam@X.Test', firstName: '  ' }, 'Sent.');
    expect((d.invoke.mock.calls[0] as unknown as [string, { body: { invites: { firstName: string }[] } }])[1].body.invites[0]!.firstName).toBe('Sam');
  });

  it('sent and resent are ok with the caller\'s message', async () => {
    for (const s of ['sent', 'resent']) expect(await sendInviteAsAdmin(db(result(s)).client, INVITE, 'Done.')).toEqual({ ok: true, message: 'Done.' });
  });

  it('with another coach is ok but says so', async () => {
    expect(await sendInviteAsAdmin(db(result('with_another_coach')).client, INVITE, 'Done.')).toEqual({
      ok: true, message: 'Done. (they are still with another coach until they accept).',
    });
  });

  it('already a member and a coach\'s email are refused with a clear reason', async () => {
    expect(await sendInviteAsAdmin(db(result('already_member')).client, INVITE, 'x')).toEqual({ ok: false, error: 'They are already a client of that coach.' });
    expect(await sendInviteAsAdmin(db(result('is_coach')).client, INVITE, 'x')).toEqual({ ok: false, error: 'That email belongs to a coach.' });
  });

  it('any other status shows the function\'s message, else the generic one', async () => {
    expect(await sendInviteAsAdmin(db(result('client_limit', 'No client places left.')).client, INVITE, 'x')).toEqual({ ok: false, error: 'No client places left.' });
    expect(await sendInviteAsAdmin(db(result('error')).client, INVITE, 'x')).toEqual(TRY_AGAIN);
  });

  it('a function error, an unreadable answer or no result is the generic error (never ok)', async () => {
    expect(await sendInviteAsAdmin(db({ error: { message: 'x' } }).client, INVITE, 'x')).toEqual(TRY_AGAIN);
    expect(await sendInviteAsAdmin(db({ data: { nope: 1 } }).client, INVITE, 'x')).toEqual(TRY_AGAIN);
    expect(await sendInviteAsAdmin(db({ data: { results: [] } }).client, INVITE, 'x')).toEqual(TRY_AGAIN);
  });
});
