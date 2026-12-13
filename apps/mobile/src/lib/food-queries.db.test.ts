// Runs only against a real local Supabase with the #382 migration applied (see the PR): set FOOD_DB_URL,
// FOOD_DB_ANON_KEY and FOOD_DB_SERVICE_KEY. Skipped in the normal run.
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { MY_FOODS_SELECT, RECENT_FOODS_SELECT, VERSION_COLUMNS } from './food-queries';

const url = process.env.FOOD_DB_URL as string | undefined;
const anon = process.env.FOOD_DB_ANON_KEY as string | undefined;
const service = process.env.FOOD_DB_SERVICE_KEY as string | undefined;

describe.skipIf(!url || !anon || !service)('Add food list queries on a real database', () => {
  it('resolve without PGRST201 and return the embeds', async () => {
    const admin = createClient(url as string, service as string, { auth: { persistSession: false } });
    const email = `food-q-${Date.now()}@example.test`;
    const created = await admin.auth.admin.createUser({ email, password: 'Passw0rd!test', email_confirm: true });
    expect(created.error).toBeNull();
    const user = createClient(url as string, anon as string, { auth: { persistSession: false } });
    expect((await user.auth.signInWithPassword({ email, password: 'Passw0rd!test' })).error).toBeNull();

    // The two app queries, as the signed-in client (no rows yet: the embed must still resolve).
    const mine = await user.from('foods').select(MY_FOODS_SELECT).eq('kind', 'custom').is('deleted_at', null).limit(5);
    expect(mine.error).toBeNull();
    const recent = await user.from('meal_items').select(RECENT_FOODS_SELECT).not('food_version_id', 'is', null).limit(5);
    expect(recent.error).toBeNull();

    // With data: a cached USDA food, read through both embeds.
    const fdc = String(900000000 + (Date.now() % 90000000));
    const cached = await admin.rpc('cache_external_food', { p_payload: { kind: 'usda', source_id: fdc, name: 'Query test oats', kcal: 380, protein: 13, carbs: 67, fat: 7 } });
    expect(cached.error).toBeNull();
    const withKind = await admin.from('food_versions').select(`${VERSION_COLUMNS}, foods!food_versions_food_id_fkey(kind)`).eq('id', cached.data as string).single();
    expect(withKind.error).toBeNull();
    expect((withKind.data as unknown as { foods: { kind: string } }).foods.kind).toBe('usda');
    const foodRow = await admin.from('foods').select(MY_FOODS_SELECT).eq('kind', 'usda').eq('source_id', fdc).single();
    expect(foodRow.error).toBeNull();
    expect((foodRow.data as unknown as { food_versions: { name: string } }).food_versions.name).toBe('Query test oats');

    // The old, ambiguous spelling is what failed.
    const ambiguous = await user.from('meal_items').select(`food_version_id, food_versions(${VERSION_COLUMNS}, foods(kind))`).limit(1);
    expect(ambiguous.error?.code).toBe('PGRST201');
  });
});
