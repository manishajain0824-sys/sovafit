import { beforeEach, describe, expect, it, vi } from 'vitest';

// A tiny PostgREST query-builder fake: records the filters and answers with `reply`.
let reply: { data: unknown; error: unknown } = { data: [], error: null };
const calls: [string, ...unknown[]][] = [];
const invoke = vi.fn(() => Promise.resolve({ data: null, error: null }));
function builder(): Record<string, unknown> {
  const b: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'is', 'limit']) {
    b[m] = (...args: unknown[]) => {
      calls.push([m, ...args]);
      return b;
    };
  }
  b.then = (ok: (v: typeof reply) => unknown) => Promise.resolve(reply).then(ok);
  return b;
}
const from = vi.fn((table: string) => {
  calls.push(['from', table]);
  return builder();
});
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
vi.mock('./supabase', () => ({ supabase: { from: (t: string) => from(t), functions: { invoke: () => invoke() } } }));

const { lookupWorkspaceBarcode } = await import('./food-items-api');
const { barcodeLookupChain } = await import('@caltracker/shared');

const ME = '11111111-1111-4111-8111-111111111111';
const version = {
  id: '33333333-3333-4333-8333-333333333333',
  food_id: '44444444-4444-4444-8444-444444444444',
  name: 'Parle bar',
  brand: null,
  kcal: 450,
  protein_g: 7,
  carbs_g: 70,
  fat_g: 15,
  fiber_g: 0,
  sugar_g: 0,
  sat_fat_g: 0,
  sodium_mg: 0,
  micros: {},
  servings: [],
};

beforeEach(() => {
  calls.length = 0;
  from.mockClear();
  invoke.mockClear();
  reply = { data: [], error: null };
});

describe('lookupWorkspaceBarcode', () => {
  it('reads only this workspace, this barcode, live custom foods', async () => {
    reply = { data: [{ id: version.food_id, owner_id: ME, owner_role: 'client', barcode: '8901234567890', created_at: '2026-12-16T10:00:00Z', food_versions: version }], error: null };
    const food = await lookupWorkspaceBarcode('ws-a', ME, '8901234567890');
    expect(calls).toContainEqual(['from', 'foods']);
    expect(calls).toContainEqual(['eq', 'kind', 'custom']);
    expect(calls).toContainEqual(['eq', 'workspace_id', 'ws-a']);
    expect(calls).toContainEqual(['eq', 'barcode', '8901234567890']);
    expect(calls).toContainEqual(['is', 'deleted_at', null]);
    expect(food).toMatchObject({ versionId: version.id, source: 'custom', ownerId: ME, barcode: '8901234567890' });
  });
  it('returns null on a miss and never queries an invalid code', async () => {
    expect(await lookupWorkspaceBarcode('ws-a', ME, '8901234567890')).toBeNull();
    calls.length = 0;
    expect(await lookupWorkspaceBarcode('ws-a', ME, '12ab')).toBeNull();
    expect(calls).toEqual([]);
  });
  it('a workspace hit makes no food-search (Open Food Facts) request', async () => {
    reply = { data: [{ id: version.food_id, owner_id: ME, owner_role: 'client', barcode: '8901234567890', created_at: '2026-12-16T10:00:00Z', food_versions: version }], error: null };
    const { lookupBarcode } = await import('./food-items-api');
    const look = barcodeLookupChain((c) => lookupWorkspaceBarcode('ws-a', ME, c), lookupBarcode);
    expect((await look('8901234567890'))?.versionId).toBe(version.id);
    expect(invoke).not.toHaveBeenCalled();
  });
  it('passes a database error up (no silent fall-through)', async () => {
    reply = { data: null, error: { code: '42501', message: 'no' } };
    await expect(lookupWorkspaceBarcode('ws-a', ME, '8901234567890')).rejects.toMatchObject({ code: '42501' });
  });
});
