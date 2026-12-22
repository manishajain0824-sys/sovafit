import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Refused, fakeDb } from '@/test/fake-db';

const requireAdmin = vi.fn((min?: string) => (role.current === 'owner' || min !== 'owner' ? Promise.resolve({ role: role.current }) : Promise.reject(new Refused('role'))));
const role = { current: 'owner' };
vi.mock('@/lib/admin', () => ({ requireAdmin: (min?: string) => requireAdmin(min) }));
let fake = fakeDb();
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve(fake.db) }));

import { POST } from './route';

const WS = '11111111-1111-4111-8111-111111111111';
const post = (fields: Record<string, string> = {}, headers: Record<string, string> = { origin: 'http://admin.test', host: 'admin.test', 'sec-fetch-site': 'same-origin' }) => {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return POST(new Request('http://admin.test/billing/export', { method: 'POST', body: form, headers }));
};
const event = { received_at: '2026-12-20T10:00:00Z', event_type: 'payment.failed', workspace_name: 'Ann, "Fit"', attempts: 1, error: null, processed_at: null, razorpay_event_id: 'ev1' };

beforeEach(() => {
  role.current = 'owner';
  requireAdmin.mockClear();
  fake = fakeDb({ admin_billing_events_export: { data: [event] } });
});

describe('POST /billing/export', () => {
  it('refuses a readonly or support admin (billing is owner-only) and asks the database nothing', async () => {
    for (const r of ['readonly', 'support']) {
      role.current = r;
      await expect(post()).rejects.toThrow(Refused);
    }
    expect(requireAdmin).toHaveBeenCalledWith('owner');
    expect(fake.calls).toEqual([]);
  });

  it('refuses a request from another site before anything else (no admin check, no export)', async () => {
    const res = await post({}, { origin: 'http://evil.test', host: 'admin.test' });
    expect(res.status).toBe(403);
    expect(requireAdmin).not.toHaveBeenCalled();
    expect(fake.calls).toEqual([]);
  });

  it('refuses a missing Origin', async () => {
    expect((await post({}, { host: 'admin.test' })).status).toBe(403);
  });

  it('an owner gets a CSV, with the filters passed to the audited export function', async () => {
    const res = await post({ ws: WS, type: 'payment.failed', test: '1' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="billing-log-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(fake.named('admin_billing_events_export')[0]!.args).toEqual({ p_ws: WS, p_type: 'payment.failed', p_show_test: true });
    const csv = await res.text();
    expect(csv.split('\r\n')[0]).toBe('received_at,event_type,workspace,result,attempts,error,processed_at,razorpay_event_id');
    expect(csv).toContain('"Ann, ""Fit"""');
  });

  it('no filters: nothing but p_show_test is sent', async () => {
    await post();
    expect(fake.named('admin_billing_events_export')[0]!.args).toEqual({ p_show_test: false });
  });

  it('a bad workspace id is 400 and is never sent to the database', async () => {
    expect((await post({ ws: 'not-a-uuid' })).status).toBe(400);
    expect(fake.calls).toEqual([]);
  });

  it('a database error is a 500 with no details and no CSV', async () => {
    fake = fakeDb({ admin_billing_events_export: { error: { message: 'secret detail' } } });
    const res = await post();
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('Could not export the billing log');
  });
});
