import { beforeEach, describe, expect, it, vi } from 'vitest';

// Billing CSV is owner-only (MJ, 21 Dec): the route asks for the owner role before it touches the database.
const requireAdmin = vi.fn<(min?: string) => Promise<unknown>>();
const rpc = vi.fn<(name: string, args: unknown) => Promise<unknown>>();
vi.mock('@/lib/admin', () => ({ requireAdmin: (min?: string) => requireAdmin(min) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc }) }));
vi.mock('@/lib/same-origin', () => ({ isSameOrigin: (r: Request) => r.headers.get('origin') === 'https://admin.test' }));

import { POST } from './route';

const post = (origin: string | null) => {
  const body = new FormData();
  return new Request('https://admin.test/billing/export', { method: 'POST', body, headers: origin ? { origin } : {} });
};

beforeEach(() => {
  requireAdmin.mockReset();
  rpc.mockReset();
});

describe('POST /billing/export', () => {
  it('a non-owner (readonly, support, coach or signed-out) is stopped before any database call', async () => {
    requireAdmin.mockRejectedValue(new Error('NEXT_REDIRECT /not-authorised'));
    await expect(POST(post('https://admin.test'))).rejects.toThrow('NEXT_REDIRECT');
    expect(requireAdmin).toHaveBeenCalledWith('owner');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('a request from another site is refused before the role is even read', async () => {
    const res = await POST(post('https://evil.test'));
    expect(res.status).toBe(403);
    expect(requireAdmin).not.toHaveBeenCalled();
  });

  it('an owner gets the CSV', async () => {
    requireAdmin.mockResolvedValue({ role: 'owner' });
    rpc.mockResolvedValue({ data: [], error: null });
    const res = await POST(post('https://admin.test'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(rpc).toHaveBeenCalledWith('admin_billing_events_export', { p_show_test: false, p_flagged_only: false });
  });
});
