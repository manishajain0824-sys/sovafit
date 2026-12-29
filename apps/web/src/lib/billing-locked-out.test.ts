import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const db = vi.hoisted(() => ({ rpc: vi.fn(), paused: null as { user_id: string } | null }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc: db.rpc }) }));
vi.mock('./billing-read', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  loadBilling: async (s: { rpc: (n: string) => Promise<{ data: unknown }> }) => (await s.rpc('my_billing')).data,
  isClientPaused: (_s: unknown, _w: string, clientId: string) => Promise.resolve(db.paused?.user_id === clientId),
}));

import { isClientLockedOut } from './billing';

const asked = {} as Parameters<typeof isClientLockedOut>[0];
beforeEach(() => {
  db.rpc.mockReset();
  db.paused = { user_id: 'paused' };
});

describe('isClientLockedOut', () => {
  it('is true for a paused client only, while paused clients are locked out', async () => {
    db.rpc.mockResolvedValue({ data: { clientsLockedOut: true } });
    expect(await isClientLockedOut(asked, 'ws', 'paused')).toBe(true);
    expect(await isClientLockedOut(asked, 'ws', 'other')).toBe(false);
  });

  it('is false while they are not, and when the limits can’t be read', async () => {
    db.rpc.mockResolvedValue({ data: { clientsLockedOut: false } });
    expect(await isClientLockedOut(asked, 'ws', 'paused')).toBe(false);
    db.rpc.mockRejectedValue(new Error('offline'));
    expect(await isClientLockedOut(asked, 'ws', 'paused')).toBe(false);
  });
});
