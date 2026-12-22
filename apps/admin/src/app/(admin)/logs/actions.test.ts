import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Refused, fakeDb } from '@/test/fake-db';

const role = { current: 'support' };
const rank: Record<string, number> = { readonly: 0, support: 1, owner: 2 };
vi.mock('@/lib/admin', () => ({
  requireAdmin: (min: string) => ((rank[role.current] ?? 0) >= (rank[min] ?? 0) ? Promise.resolve({ userId: 'me', role: role.current }) : Promise.reject(new Refused('role'))),
}));
let fake = fakeDb();
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(fake.db) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const sendInviteAsAdmin = vi.fn<(...a: unknown[]) => Promise<unknown>>(() => Promise.resolve({ ok: true, message: 'sent' }));
vi.mock('@/lib/send-invite', () => ({ sendInviteAsAdmin: (...a: unknown[]) => sendInviteAsAdmin(...a) }));

import { cancelInvite, resendInvite } from './actions';

const ID = '44444444-4444-4444-8444-444444444444';
const invite = { id: ID, status: 'pending', workspace_id: 'w1', email: 'sam@x.test', first_name: null, last_name: 'Lee' };

beforeEach(() => {
  role.current = 'support';
  fake = fakeDb({ admin_invite_log: { data: [invite] }, admin_cancel_invite: { data: null } });
  sendInviteAsAdmin.mockClear();
});

describe('resendInvite', () => {
  it('readonly admins are refused; support may resend', async () => {
    role.current = 'readonly';
    await expect(resendInvite(ID)).rejects.toThrow(Refused);
    expect(fake.calls).toEqual([]);
    role.current = 'support';
    expect((await resendInvite(ID)).ok).toBe(true);
  });

  it('refuses a bad id without reading the log', async () => {
    expect((await resendInvite('x')).ok).toBe(false);
    expect(fake.calls).toEqual([]);
  });

  it('sends the invite again with the invite\'s own details (no first name becomes empty)', async () => {
    expect(await resendInvite(ID)).toEqual({ ok: true, message: 'sent' });
    expect(sendInviteAsAdmin.mock.calls[0]!.slice(1)).toEqual([
      { workspaceId: 'w1', email: 'sam@x.test', firstName: '', lastName: 'Lee' },
      'Invite sent to sam@x.test',
    ]);
  });

  it('says so when the invite is gone or already accepted, and sends nothing', async () => {
    fake = fakeDb({ admin_invite_log: { data: [] } });
    expect(await resendInvite(ID)).toEqual({ ok: false, error: 'That invite no longer exists.' });
    fake = fakeDb({ admin_invite_log: { data: [{ ...invite, status: 'accepted' }] } });
    expect(await resendInvite(ID)).toEqual({ ok: false, error: 'That invite was already accepted.' });
    expect(sendInviteAsAdmin).not.toHaveBeenCalled();
  });

  it('a failed log read is shown as a sentence, not a crash', async () => {
    fake = fakeDb({ admin_invite_log: { error: { message: 'admin: sign in again' } } });
    expect(await resendInvite(ID)).toEqual({ ok: false, error: 'Your admin session ended. Sign in again.' });
  });

  it('passes the send failure on', async () => {
    sendInviteAsAdmin.mockResolvedValueOnce({ ok: false, error: 'That email belongs to a coach.' });
    expect(await resendInvite(ID)).toEqual({ ok: false, error: 'That email belongs to a coach.' });
  });
});

describe('cancelInvite', () => {
  it('readonly refused; bad id refused; support cancels', async () => {
    role.current = 'readonly';
    await expect(cancelInvite(ID)).rejects.toThrow(Refused);
    role.current = 'support';
    expect((await cancelInvite('x')).ok).toBe(false);
    expect(fake.calls).toEqual([]);
    expect(await cancelInvite(ID)).toEqual({ ok: true, message: 'Invite cancelled' });
    expect(fake.named('admin_cancel_invite')[0]!.args).toEqual({ p_invite_id: ID });
  });

  it('the database refusing is an error, not "cancelled"', async () => {
    fake = fakeDb({ admin_cancel_invite: { error: { code: '42501', message: 'x' } } });
    expect(await cancelInvite(ID)).toEqual({ ok: false, error: "You don't have permission to do that." });
  });
});
