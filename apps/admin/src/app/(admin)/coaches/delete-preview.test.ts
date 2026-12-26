import { beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ requireAdmin: vi.fn(), rpc: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/admin', () => ({ requireAdmin: m.requireAdmin }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc: m.rpc }) }));

import { loadDeletePreview } from './actions';

const WS = '11111111-1111-4111-8111-111111111111';
const preview = { workspace_id: WS, blocker: 'Razorpay may still charge', blocker_kind: 'may_charge' };
const answers = (list: { data: unknown; error: unknown }) =>
  m.rpc.mockImplementation((name: string) => Promise.resolve(name === 'admin_billing_list' ? list : { data: preview, error: null }));

beforeEach(() => {
  vi.clearAllMocks();
  m.requireAdmin.mockResolvedValue({ userId: 'adm' });
});

it('only an owner admin gets it', async () => {
  m.requireAdmin.mockRejectedValue(new Error('redirect'));
  await expect(loadDeletePreview(WS)).rejects.toThrow('redirect');
  expect(m.requireAdmin).toHaveBeenCalledWith('owner');
  expect(m.rpc).not.toHaveBeenCalled();
});

it('brings only this coach’s rows about a subscription', async () => {
  const sub = { kind: 'deletion_blocked', subscription_id: 'sub_6' };
  answers({ data: [sub, { kind: 'receipt_held' }, { kind: 'flagged' }], error: null });
  expect(await loadDeletePreview(WS)).toEqual({ ok: true, preview, billing: [sub] });
  expect(m.rpc).toHaveBeenCalledWith('admin_billing_list', { p_ws: WS });
});

it('still says why the coach can’t be deleted when the rows don’t load', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  answers({ data: null, error: { code: '57014' } });
  expect(await loadDeletePreview(WS)).toEqual({ ok: true, preview, billing: [] });
});
