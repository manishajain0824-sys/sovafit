// Runs only against a real local Supabase with the #382 migration applied (see the PR): set FOOD_DB_URL,
// FOOD_DB_ANON_KEY and FOOD_DB_SERVICE_KEY. Skipped in the normal run.
import type { Database } from '@caltracker/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { deleteMealIfEmpty, deleteZeroMeal, FAVOURITE_FOODS_SELECT, LOGGED_ITEMS_SELECT, MY_FOODS_SELECT, RECENT_FOODS_SELECT, VERSION_COLUMNS } from './food-queries';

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
    const favs = await user.from('food_favourites').select(FAVOURITE_FOODS_SELECT).limit(5);
    expect(favs.error).toBeNull();
    const logged = await user.from('meal_items').select(LOGGED_ITEMS_SELECT).not('food_version_id', 'is', null).limit(5);
    expect(logged.error).toBeNull();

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

    // The atomic add used by the app: a new meal and its item in one call; a refused call leaves no meal behind.
    const me = created.data.user?.id as string;
    const ws = await admin.from('workspaces').insert({ name: 'Food query test' }).select('id').single();
    expect(ws.error).toBeNull();
    const wsId = (ws.data as { id: string }).id;
    expect((await admin.from('workspace_members').insert({ workspace_id: wsId, user_id: me, role: 'client' })).error).toBeNull();
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const goodItem = { food_version_id: cached.data as string, serving_label: 'g', quantity: 100 };
    const mealId = crypto.randomUUID();
    const made = await user.rpc('add_food_to_new_meal', { p_meal_id: mealId, p_workspace_id: wsId, p_eaten_at: now.toISOString(), p_eaten_on: today, p_items: [goodItem] });
    expect(made.error).toBeNull();
    expect(made.data).toBe(mealId);
    const meal = await user.from('meals').select('calories').eq('id', mealId).single();
    expect(Number((meal.data as { calories: number }).calories)).toBe(380);
    const badId = crypto.randomUUID();
    const refused = await user.rpc('add_food_to_new_meal', { p_meal_id: badId, p_workspace_id: wsId, p_eaten_at: now.toISOString(), p_eaten_on: today, p_items: [] });
    expect(refused.error?.code).toBe('22023');
    expect((await user.from('meals').select('id').eq('id', badId)).data).toEqual([]);

    // Undo: the meal goes with its last food, and only then.
    const asApp = user as SupabaseClient<Database>;
    const zeroFood = await admin.rpc('cache_external_food', { p_payload: { kind: 'usda', source_id: String(Number(fdc) + 1), name: 'Query test water', kcal: 0, protein: 0, carbs: 0, fat: 0 } });
    const add = async (id: string, versions: string[]) =>
      expect((await user.rpc('add_food_to_new_meal', { p_meal_id: id, p_workspace_id: wsId, p_eaten_at: now.toISOString(), p_eaten_on: today, p_items: versions.map((v) => ({ ...goodItem, food_version_id: v })) })).error).toBeNull();
    const there = async (id: string) => ((await user.from('meals').select('id').eq('id', id)).data ?? []).length === 1;
    const removeOne = async (id: string) => {
      const item = await user.from('meal_items').select('id').eq('meal_id', id).limit(1).single();
      expect((await user.rpc('delete_meal_item', { p_item_id: (item.data as { id: string }).id })).error).toBeNull();
    };
    const oats = cached.data as string;
    const [one, two, water, named, noted] = Array.from({ length: 5 }, () => crypto.randomUUID()) as [string, string, string, string, string];
    await add(one, [oats]);
    expect((await deleteZeroMeal(asApp, one)).error).toBeNull(); // a food that came in after the first look
    expect(await there(one)).toBe(true);
    await removeOne(one);
    expect(await deleteMealIfEmpty(asApp, one)).toBeNull();
    expect(await there(one)).toBe(false);
    await add(two, [oats, oats]);
    await removeOne(two);
    expect(await deleteMealIfEmpty(asApp, two)).toBeNull();
    expect(await there(two)).toBe(true);
    await add(water, [zeroFood.data as string]);
    expect(await deleteMealIfEmpty(asApp, water)).toBeNull();
    expect(await there(water)).toBe(true);
    for (const [id, change] of [[named, { name: 'Lunch' }], [noted, { note: 'ate out' }]] as const) {
      await add(id, [oats]);
      expect((await user.from('meals').update(change).eq('id', id)).error).toBeNull();
      await removeOne(id);
      expect(await deleteMealIfEmpty(asApp, id)).toBeNull();
      expect(await there(id)).toBe(true);
    }

    // The old, ambiguous spelling is what failed.
    const ambiguous = await user.from('meal_items').select(`food_version_id, food_versions(${VERSION_COLUMNS}, foods(kind))`).limit(1);
    expect(ambiguous.error?.code).toBe('PGRST201');
  });
});
