import { describe, expect, it, vi } from 'vitest';

// N5: the New meal plan page must make the same number of reads whatever the client count (Cloudflare Workers cap subrequests per request).
let reads = 0;
let clientIds: string[] = [];
function table(name: string) {
  const rows = (): unknown[] => {
    if (name === 'workspace_members') return clientIds.map((user_id) => ({ user_id }));
    if (name === 'profiles') return clientIds.map((id) => ({ id, full_name: `Client ${id}`, first_name: `C${id}`, time_zone: 'UTC' }));
    if (name === 'nutrition_targets') return clientIds.map((client_id) => ({ client_id, calories: 2000, protein_g: 100, carbs_g: 200, fat_g: 60, min_calories: null }));
    if (name === 'paused_clients') return [{ user_id: 'c0' }];
    if (name === 'client_meal_plans') return clientIds.slice(0, 1).flatMap((client_id) => [{ client_id, plan_id: 'p1', starts_on: '2026-12-01', ends_on: '2027-01-10', meal_plans: { name: 'Summer cut' } }, { client_id, plan_id: 'p2', starts_on: '2027-01-04', ends_on: '2027-02-01', meal_plans: { name: 'Later' } }]);
    return [];
  };
  const b: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'in', 'lte', 'gte', 'order', 'limit', 'range']) b[m] = () => b;
  b.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => {
    reads += 1;
    return Promise.resolve({ data: rows(), error: null }).then(ok, bad);
  };
  return b;
}
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ from: (n: string) => table(n) }) }));

let billingEnforced = true;
vi.mock('@/lib/billing-read', () => ({ loadBilling: () => Promise.resolve({ enforced: billingEnforced, paused: 1 }) }));

describe('listAssignClients reads', () => {
  it('makes the same number of reads for 1, 5 and 25 clients', async () => {
    const { listAssignClients } = await import('./meal-plans');
    const counts: number[] = [];
    for (const n of [1, 5, 25]) {
      clientIds = Array.from({ length: n }, (_v, i) => `c${i}`);
      reads = 0;
      const out = await listAssignClients('ws');
      expect(out).toHaveLength(n);
      expect(out.find((c) => c.id === 'c0')).toMatchObject({ paused: true });
      expect(out.find((c) => c.id === 'c0')?.runs).toEqual([{ planId: 'p1', name: 'Summer cut', startsOn: '2026-12-01', endsOn: '2027-01-10' }, { planId: 'p2', name: 'Later', startsOn: '2027-01-04', endsOn: '2027-02-01' }]);
      if (n > 1) expect(out.find((c) => c.id === 'c1')?.paused).toBeUndefined();
      counts.push(reads);
    }
    expect(counts[1]).toBe(counts[0]);
    expect(counts[2]).toBe(counts[0]);
    expect(counts[0]!).toBeLessThanOrEqual(8);
  });

  it('billing off: nobody is greyed and paused_clients is not read', async () => {
    const { listAssignClients } = await import('./meal-plans');
    billingEnforced = false;
    try {
      clientIds = ['c0', 'c1'];
      reads = 0;
      const off = await listAssignClients('ws');
      const readsOff = reads;
      expect(off.every((c) => c.paused === undefined)).toBe(true);
      billingEnforced = true;
      reads = 0;
      await listAssignClients('ws');
      expect(readsOff).toBe(reads - 1);
    } finally {
      billingEnforced = true;
    }
  });
});
