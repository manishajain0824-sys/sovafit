import { describe, expect, it, vi } from 'vitest';
import { loadBillingByWorkspace } from './billing-data';

const client = (rows: unknown) => {
  const rpc = vi.fn().mockResolvedValue({ data: rows, error: null });
  return { rpc } as unknown as Parameters<typeof loadBillingByWorkspace>[0] & { rpc: typeof rpc };
};

describe('loadBillingByWorkspace (billing is owner-only)', () => {
  it('asks nothing and returns nothing for readonly and support admins', async () => {
    for (const role of ['readonly', 'support'] as const) {
      const c = client([{ workspace_id: 'w1' }]);
      expect((await loadBillingByWorkspace(c, role)).size).toBe(0);
      expect(c.rpc).not.toHaveBeenCalled();
    }
  });

  it('loads every workspace for an owner', async () => {
    const c = client([{ workspace_id: 'w1' }, { workspace_id: 'w2' }]);
    const m = await loadBillingByWorkspace(c, 'owner');
    expect([...m.keys()]).toEqual(['w1', 'w2']);
    expect(c.rpc).toHaveBeenCalledWith('admin_billing_coaches');
  });
});
