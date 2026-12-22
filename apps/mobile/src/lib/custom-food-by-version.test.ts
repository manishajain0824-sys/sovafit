import { describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const rows: Record<string, unknown> = { food_versions: { food_id: 'food-1' }, foods: { id: 'food-1', owner_id: 'u', barcode: null, food_versions: null } };
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
vi.mock('./supabase', () => ({
  supabase: {
    from: (t: string) => {
      calls.push(`from:${t}`);
      const c: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'is']) c[m] = (...a: unknown[]) => (calls.push(`${m}:${a.join(',')}`), c);
      c.maybeSingle = () => Promise.resolve({ data: rows[t], error: null });
      return c;
    },
  },
}));

const { fetchCustomFoodByVersion } = await import('./food-items-api');

describe('fetchCustomFoodByVersion', () => {
  it('finds the food through the version id that save_custom_food returns (not the food id)', async () => {
    await fetchCustomFoodByVersion('ver-9');
    expect(calls.slice(0, 3)).toEqual(['from:food_versions', 'select:food_id', 'eq:id,ver-9']);
    expect(calls).toContain('eq:id,food-1');
  });
});
