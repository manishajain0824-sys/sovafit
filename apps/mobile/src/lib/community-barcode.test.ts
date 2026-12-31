// Shared barcodes: the database calls, and how the Food screens use them (the screens themselves need a phone).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

let reply: { data: unknown; error: unknown } = { data: null, error: null };
const calls: [string, ...unknown[]][] = [];
const rpc = vi.fn<(...a: unknown[]) => Promise<typeof reply>>(() => Promise.resolve(reply));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
vi.mock('./supabase', () => {
  const b: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'is']) b[m] = (...args: unknown[]) => (calls.push([m, ...args]), b);
  b.maybeSingle = () => Promise.resolve(reply);
  return { supabase: { from: (t: string) => (calls.push(['from', t]), b), rpc: (...a: unknown[]) => rpc(...a) } };
});

const { FoodCallError, lookupCommunityBarcode, reportCommunityFood, saveSharedFood } = await import('./food-items-api');
const version = { id: 'v1', food_id: 'f1', name: 'Roti', brand: null, kcal: 420, protein_g: 14, carbs_g: 60, fat_g: 15, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, micros: {}, servings: [] };

beforeEach(() => {
  calls.length = 0;
  rpc.mockClear();
  reply = { data: null, error: null };
});

describe('the calls', () => {
  it('looks for a food that is shared now, under the 14-digit key', async () => {
    reply = { data: { food_versions: version }, error: null };
    expect(await lookupCommunityBarcode('8901234567890')).toMatchObject({ source: 'community', versionId: 'v1', snapshot: { name: 'Roti' } });
    expect(calls).toContainEqual(['eq', 'kind', 'community']);
    expect(calls).toContainEqual(['eq', 'source_id', '08901234567890']);
    expect(calls).toContainEqual(['is', 'deleted_at', null]);
  });
  it('nothing shared is null, and a code that is not a barcode asks nothing', async () => {
    expect(await lookupCommunityBarcode('8901234567890')).toBeNull();
    calls.length = 0;
    expect(await lookupCommunityBarcode('abc')).toBeNull();
    expect(calls).toEqual([]);
  });
  it('saving passes the choice on and reads the answer', async () => {
    reply = { data: { version_id: 'v1', status: 'held', reasons: ['calories_mismatch'] }, error: null };
    expect(await saveSharedFood({ name: 'Roti' }, true)).toEqual({ versionId: 'v1', status: 'held', reasons: ['calories_mismatch'] });
    expect(rpc).toHaveBeenCalledWith('save_shared_food', { p_food: { name: 'Roti' }, p_share: true });
    reply = { data: { nonsense: true }, error: null };
    await expect(saveSharedFood({}, true)).rejects.toBeInstanceOf(FoodCallError);
  });
  it("a daily limit carries the server's sentence; other errors never show the server's words", async () => {
    reply = { data: null, error: { code: 'PT429', message: 'rate_limited', hint: 'Try again tomorrow.' } };
    await expect(reportCommunityFood('v1', 'numbers')).rejects.toMatchObject({ code: 'PT429', hint: 'Try again tomorrow.' });
    reply = { data: null, error: { code: '42501', message: 'x', hint: 'internal' } };
    await expect(reportCommunityFood('v1', 'numbers')).rejects.toMatchObject({ hint: null });
  });
});

const read = (f: string) => readFileSync(resolve(__dirname, '../app/(app)/food', f), 'utf8');
describe('the screens', () => {
  const [scan, custom, detail, saved] = ['scan.tsx', 'custom.tsx', 'detail.tsx', 'saved.tsx'].map(read) as [string, string, string, string];
  it('a scan tries the shared foods last', () => expect(scan).toContain('lookupBarcode, lookupCommunityBarcode);'));
  it('sharing is offered only after a scan, and starts off', () => {
    expect(custom).toContain("const again = editId !== null && params.share === '1';");
    expect(custom).toContain('const canShare = barcode !== null || again;');
    expect(custom).toContain('useState(again)');
    expect(custom).toContain("canShare && (share || again) ? await saveSharedFood(r.food, share) : { versionId: await saveCustomFood(r.food), status: 'private' }");
  });
  it('Saved says shared or waiting, and why', () => {
    for (const s of ['Thanks. It helps others too.', 'Saved for you. Not shared yet.', 'Why it is waiting', 'Add to ${meal}', 'title="Done"']) expect(saved).toContain(s);
  });
  it('a shared food says to check the pack, can be reported, and keeps no heart', () => {
    expect(detail).toContain('title="Check it against your pack" line="Someone typed this in. It can be wrong."');
    expect(detail).toContain('title="Report wrong"');
    expect(detail).toContain('item && serving && !community ? (');
  });
});
