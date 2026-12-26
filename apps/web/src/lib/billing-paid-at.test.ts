import { describe, expect, it } from 'vitest';
import { loadPaidAt } from './billing-read';

const row = (o: object) => ({ status: 'captured', amount_minor: 39000, currency: 'USD', paid_at: '2026-12-20T09:00:00Z', ...o });
const read = (data: object[] | null, error: object | null = null) => {
  const calls: unknown[] = [];
  const supabase = { rpc: (name: string, args: unknown) => (calls.push([name, args]), Promise.resolve({ data, error })) };
  return loadPaidAt(supabase as never, 'ws-1', { minor: 39000, currency: 'USD' }).then((paidAt) => ({ paidAt, calls }));
};

describe('loadPaidAt', () => {
  it('the newest payment of this price, asked for this workspace', async () => {
    const r = await read([row({}), row({ paid_at: '2025-12-20T09:00:00Z' })]);
    expect(r.paidAt).toBe('2026-12-20T09:00:00Z');
    expect(r.calls).toEqual([['my_billing_payments', { p_ws: 'ws-1' }]]);
  });
  it('another price, another currency or a refunded payment does not count', async () => {
    for (const o of [{ amount_minor: 3900 }, { currency: 'INR' }, { status: 'refunded' }]) expect((await read([row(o)])).paidAt).toBeNull();
  });
  it('unknown: no date, no payments, not readable', async () => {
    expect((await read([row({ paid_at: null })])).paidAt).toBeNull();
    expect((await read([])).paidAt).toBeNull();
    expect((await read(null, { code: '42501' })).paidAt).toBeNull();
  });
});
