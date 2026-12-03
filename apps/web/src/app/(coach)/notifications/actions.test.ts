import { beforeEach, describe, expect, it, vi } from 'vitest';

// Opening a client's Metrics tab marks that client's "New value" notifications read: best effort, never an error.
const calls: { fn: string; args: unknown }[] = [];
let rpcError: { code: string; message: string } | null = null;
const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'ws' }) }));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () =>
    Promise.resolve({
      rpc: (fn: string, args: unknown) => {
        calls.push({ fn, args });
        return Promise.resolve({ data: rpcError ? null : 1, error: rpcError });
      },
    }),
}));

import { markAllNotificationsRead, markClientMetricNotificationsRead, markNotificationRead } from './actions';

const CLIENT = '00000000-0000-4000-8000-000000000002';

beforeEach(() => {
  calls.length = 0;
  rpcError = null;
  warn.mockClear();
});

describe('markClientMetricNotificationsRead', () => {
  it("marks that client's notifications read", async () => {
    await markClientMetricNotificationsRead(CLIENT);
    expect(calls).toEqual([{ fn: 'mark_coach_notifications_read', args: { p_client: CLIENT, p_workspace: 'ws' } }]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('refuses a bad id before any query', async () => {
    await markClientMetricNotificationsRead('x');
    expect(calls).toHaveLength(0);
  });

  it('logs a failure instead of throwing', async () => {
    rpcError = { code: '08006', message: 'gone' };
    await expect(markClientMetricNotificationsRead(CLIENT)).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).not.toContain(CLIENT);
  });
});

describe('markNotificationRead and markAllNotificationsRead', () => {
  const ID = '00000000-0000-4000-8000-000000000009';
  it('marks one line by id, and refuses a bad id', async () => {
    await markNotificationRead(ID);
    await markNotificationRead('nope');
    expect(calls).toEqual([{ fn: 'mark_coach_notifications_read', args: { p_ids: [ID], p_workspace: 'ws' } }]);
  });

  it('marks all lines of the active workspace, and throws (after logging) when that fails', async () => {
    await markAllNotificationsRead();
    expect(calls).toEqual([{ fn: 'mark_coach_notifications_read', args: { p_workspace: 'ws' } }]);
    rpcError = { code: '08006', message: 'gone' };
    await expect(markAllNotificationsRead()).rejects.toThrow('mark_all_failed');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
