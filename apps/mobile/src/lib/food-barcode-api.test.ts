import { beforeEach, describe, expect, it, vi } from 'vitest';

let reply: { data?: unknown; error?: unknown } = {};
const invoke = vi.fn<(name: string, opts: { body: Record<string, unknown> }) => Promise<typeof reply>>(() => Promise.resolve(reply));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
vi.mock('./supabase', () => ({ supabase: { functions: { invoke: (n: string, o: { body: Record<string, unknown> }) => invoke(n, o) } } }));

const { FoodCallError, lookupBarcode } = await import('./food-items-api');

const food = {
  food: {
    source: 'off',
    version_id: '11111111-1111-4111-8111-111111111111',
    attribution: 'Data from Open Food Facts',
    snapshot: { name: 'Peanut crunch bar', brand: 'Acme', per100g: { kcal: 480, protein: 20, carbs: 40, fat: 25 }, servings: [{ label: '1 bar', grams: 40 }] },
  },
};

beforeEach(() => {
  invoke.mockClear();
  reply = {};
});

describe('lookupBarcode', () => {
  it('sends only the digits to the existing barcode action', async () => {
    reply = { data: food };
    const r = await lookupBarcode('5449000000996');
    expect(invoke).toHaveBeenCalledWith('food-search', { body: { action: 'barcode', code: '5449000000996' } });
    expect(r?.snapshot.name).toBe('Peanut crunch bar');
    expect(r?.source).toBe('off');
    expect(r?.attribution).toBe('Data from Open Food Facts');
  });
  it('returns null when no database knows it (404 not_found)', async () => {
    reply = { error: { context: new Response(JSON.stringify({ error: 'not_found' }), { status: 404 }) } };
    expect(await lookupBarcode('5449000000996')).toBeNull();
  });
  it('keeps other failures as food errors', async () => {
    reply = { error: { context: new Response(JSON.stringify({ error: 'food_search_busy' }), { status: 429 }) } };
    await expect(lookupBarcode('5449000000996')).rejects.toMatchObject({ code: 'food_search_busy' });
  });
  it('refuses invalid digits without calling out', async () => {
    await expect(lookupBarcode('12ab')).rejects.toBeInstanceOf(FoodCallError);
    expect(invoke).not.toHaveBeenCalled();
  });
});
