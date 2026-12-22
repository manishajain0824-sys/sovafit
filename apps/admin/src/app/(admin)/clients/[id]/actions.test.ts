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
const sendInviteAsAdmin = vi.fn<(...a: unknown[]) => Promise<unknown>>(() => Promise.resolve({ ok: true, message: 'Removed and invited' }));
vi.mock('@/lib/send-invite', () => ({ sendInviteAsAdmin: (...a: unknown[]) => sendInviteAsAdmin(...a) }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: {} }) }));
vi.mock('@/lib/supabase/keys', () => ({ supabasePublicKey: () => 'pk' }));
const sendClientResetEmail = vi.fn<(...a: unknown[]) => Promise<{ error: unknown }>>(() => Promise.resolve({ error: null }));
vi.mock('@/lib/client-reset', () => ({ sendClientResetEmail: (...a: unknown[]) => sendClientResetEmail(...a) }));

import { moveClient, restoreClient, sendPasswordReset, sendTestPush } from './actions';

const U = '55555555-5555-4555-8555-555555555555';
const FROM = '66666666-6666-4666-8666-666666666666';
const TO = '77777777-7777-4777-8777-777777777777';
const removed = { workspace_id: FROM, workspace_name: 'Old Fit', email: 'sam@x.test', first_name: 'Sam', last_name: 'Lee' };
const form = (ws?: string) => {
  const f = new FormData();
  if (ws) f.set('workspace_id', ws);
  return f;
};

beforeEach(() => {
  role.current = 'support';
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://db.test';
  fake = fakeDb({
    admin_client: { data: { email: 'sam@x.test', removed } },
    admin_coaches: { data: [{ workspace_id: TO, workspace_name: 'New Fit' }] },
    admin_move_client: { data: null },
    admin_log_action: { data: null },
    admin_send_test_push: { data: null },
  });
  sendInviteAsAdmin.mockClear();
  sendInviteAsAdmin.mockResolvedValue({ ok: true, message: 'Removed and invited' });
  sendClientResetEmail.mockClear();
  sendClientResetEmail.mockResolvedValue({ error: null });
});

describe('every client action is support or higher', () => {
  it('readonly is refused by all of them and touches nothing', async () => {
    role.current = 'readonly';
    await expect(sendPasswordReset(U)).rejects.toThrow(Refused);
    await expect(sendTestPush(U)).rejects.toThrow(Refused);
    await expect(moveClient(U, FROM, form(TO))).rejects.toThrow(Refused);
    await expect(restoreClient(U)).rejects.toThrow(Refused);
    expect(fake.calls).toEqual([]);
  });
});

describe('moveClient', () => {
  it('moves, then invites the client to the new coach', async () => {
    expect(await moveClient(U, FROM, form(TO))).toEqual({ ok: true, message: 'Removed and invited' });
    expect(fake.named('admin_move_client')[0]!.args).toEqual({ p_user_id: U, p_from_workspace_id: FROM, p_to_workspace_id: TO });
    expect(sendInviteAsAdmin.mock.calls[0]!.slice(1)).toEqual([
      { workspaceId: TO, email: 'sam@x.test', firstName: 'Sam', lastName: 'Lee' },
      'Removed from Old Fit and invited to New Fit',
    ]);
  });

  it('refuses bad ids, no target, the same coach, or a coach that does not exist, before moving anyone', async () => {
    expect((await moveClient('x', FROM, form(TO))).ok).toBe(false);
    expect(await moveClient(U, FROM, form())).toEqual({ ok: false, error: 'Pick the new coach.' });
    expect(await moveClient(U, FROM, form(FROM))).toEqual({ ok: false, error: 'Pick the new coach.' });
    expect(await moveClient(U, FROM, form('88888888-8888-4888-8888-888888888888'))).toEqual({ ok: false, error: 'Pick the new coach.' });
    expect(fake.named('admin_move_client')).toEqual([]);
  });

  it('a refused move sends no invite', async () => {
    fake = fakeDb({ admin_coaches: { data: [{ workspace_id: TO, workspace_name: 'New Fit' }] }, admin_move_client: { error: { message: 'admin: that client is not with that coach' } } });
    expect(await moveClient(U, FROM, form(TO))).toEqual({ ok: false, error: 'That client is not with that coach.' });
    expect(sendInviteAsAdmin).not.toHaveBeenCalled();
  });

  it('removed but the invite failed: says so and names both (client is a past client, not lost)', async () => {
    sendInviteAsAdmin.mockResolvedValueOnce({ ok: false, error: 'That email belongs to a coach.' });
    expect(await moveClient(U, FROM, form(TO))).toEqual({ ok: false, error: 'Removed from Old Fit, but the invite failed: That email belongs to a coach.' });
  });

  it('removed but the past-client record cannot be read: tells the admin to Restore or retry', async () => {
    fake = fakeDb({ admin_client: { data: { email: 'sam@x.test', removed: null } }, admin_coaches: { data: [{ workspace_id: TO, workspace_name: 'New Fit' }] }, admin_move_client: { data: null } });
    const r = await moveClient(U, FROM, form(TO));
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain('Use Restore or try again');
    expect(sendInviteAsAdmin).not.toHaveBeenCalled();
  });
});

describe('restoreClient', () => {
  it('invites them back to the coach they were removed from', async () => {
    await restoreClient(U);
    expect(sendInviteAsAdmin.mock.calls[0]!.slice(1)).toEqual([
      { workspaceId: FROM, email: 'sam@x.test', firstName: 'Sam', lastName: 'Lee' },
      'Invite sent to rejoin Old Fit',
    ]);
  });

  it('refuses someone who is not a removed client, a bad id, or an unreadable client', async () => {
    expect((await restoreClient('x')).ok).toBe(false);
    fake = fakeDb({ admin_client: { data: { email: 'sam@x.test', removed: null } } });
    expect(await restoreClient(U)).toEqual({ ok: false, error: 'They are not a removed client.' });
    fake = fakeDb({ admin_client: { error: { message: 'admin: no such client' } } });
    expect(await restoreClient(U)).toEqual({ ok: false, error: 'No such client.' });
    expect(sendInviteAsAdmin).not.toHaveBeenCalled();
  });
});

describe('sendPasswordReset', () => {
  it('writes the audit row before sending the email', async () => {
    const order: string[] = [];
    fake = fakeDb({ admin_client: { data: { email: 'sam@x.test' } }, admin_log_action: () => (order.push('audit'), { data: null }) });
    sendClientResetEmail.mockImplementationOnce(() => (order.push('email'), Promise.resolve({ error: null })));
    expect(await sendPasswordReset(U)).toEqual({ ok: true, message: 'Password reset email sent to sam@x.test' });
    expect(order).toEqual(['audit', 'email']);
    expect(fake.named('admin_log_action')[0]!.args).toEqual({ p_action: 'password_reset', p_target: U, p_details: {} });
  });

  it('no audit row means no email', async () => {
    fake = fakeDb({ admin_client: { data: { email: 'sam@x.test' } }, admin_log_action: { error: { code: '42501', message: 'x' } } });
    expect(await sendPasswordReset(U)).toEqual({ ok: false, error: "You don't have permission to do that." });
    expect(sendClientResetEmail).not.toHaveBeenCalled();
  });

  it('a client with no email, a bad id, or a mail failure never reports success', async () => {
    expect((await sendPasswordReset('x')).ok).toBe(false);
    fake = fakeDb({ admin_client: { data: { email: null } } });
    expect((await sendPasswordReset(U)).ok).toBe(false);
    fake = fakeDb({ admin_client: { data: { email: 'sam@x.test' } }, admin_log_action: { data: null } });
    sendClientResetEmail.mockResolvedValueOnce({ error: { message: 'smtp' } });
    expect(await sendPasswordReset(U)).toEqual({ ok: false, error: "Couldn't send the reset email. Please try again in a minute." });
  });
});

describe('sendTestPush', () => {
  it('queues a test notification; bad id and refusal are errors', async () => {
    expect((await sendTestPush(U)).ok).toBe(true);
    expect(fake.named('admin_send_test_push')[0]!.args).toEqual({ p_user_id: U });
    expect((await sendTestPush('x')).ok).toBe(false);
    fake = fakeDb({ admin_send_test_push: { error: { message: 'admin: that client has no device registered' } } });
    expect(await sendTestPush(U)).toEqual({ ok: false, error: 'That client has no device registered.' });
  });
});
