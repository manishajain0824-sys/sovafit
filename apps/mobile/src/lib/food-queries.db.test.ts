// Runs only against a real local Supabase with the #382 migration applied (see the PR): set FOOD_DB_URL,
// FOOD_DB_ANON_KEY and FOOD_DB_SERVICE_KEY. Skipped in the normal run.
import type { Database } from '@caltracker/shared';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { deleteMealIfEmpty, deleteZeroMeal, FAVOURITE_FOODS_SELECT, LABEL_NUMBERS_SELECT, NEWEST_VERSIONS_SELECT, LOGGED_ITEMS_SELECT, MY_FOODS_SELECT, readMealSeen, RECENT_FOODS_SELECT, VERSION_COLUMNS } from './food-queries';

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

    const newest = await user.from('food_versions').select(NEWEST_VERSIONS_SELECT).limit(5);
    expect(newest.error).toBeNull();
    const label = await user.from('food_versions').select(LABEL_NUMBERS_SELECT).limit(5);
    expect(label.error).toBeNull();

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

    // The two reads by version id, as the signed-in client: the newest version embeds, and an empty label number stays null.
    const pair = await user.from('food_versions').select(NEWEST_VERSIONS_SELECT).in('id', [cached.data as string]);
    expect(pair.error).toBeNull();
    expect(pair.data).toMatchObject([{ id: cached.data as string, kcal: 380, foods: { food_versions: { id: cached.data as string, kcal: 380 } } }]);
    const numbers = await user.from('food_versions').select(LABEL_NUMBERS_SELECT).in('id', [cached.data as string]);
    expect(numbers.error).toBeNull();
    expect(numbers.data).toMatchObject([{ id: cached.data as string, sugar_g: null, sat_fat_g: null, sodium_mg: null }]);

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
    const seenOf = async (id: string) => (await readMealSeen(asApp, id)).data?.updated_at as string;
    expect((await deleteZeroMeal(asApp, one, await seenOf(one))).error).toBeNull(); // it still has its food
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

    // Water added while the Undo is still checking: every number is 0 again, but the meal changed, so it stays.
    const [raced, labelled, pictured, planned, theirs] = Array.from({ length: 5 }, () => crypto.randomUUID()) as [string, string, string, string, string];
    await add(raced, [oats]);
    await removeOne(raced);
    const before = await seenOf(raced);
    expect((await user.rpc('add_meal_items', { p_meal_id: raced, p_items: [{ ...goodItem, food_version_id: zeroFood.data as string }] })).error).toBeNull();
    expect((await deleteZeroMeal(asApp, raced, before)).error).toBeNull();
    expect(await there(raced)).toBe(true);
    await removeOne(raced);
    // Any other change in between keeps it as well (here only its time, so nothing but updated_at can tell).
    const emptied = await seenOf(raced);
    expect((await user.from('meals').update({ eaten_at: new Date(now.getTime() - 60_000).toISOString() }).eq('id', raced)).error).toBeNull();
    expect((await deleteZeroMeal(asApp, raced, emptied)).error).toBeNull();
    expect(await there(raced)).toBe(true);
    expect(await deleteMealIfEmpty(asApp, raced)).toBeNull();
    expect(await there(raced)).toBe(false);

    const bare = (id: string, more: object = {}) => ({ id, workspace_id: wsId, client_id: me, eaten_at: now.toISOString(), eaten_on: today, calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0, ...more });
    const put = async (row: object) => expect((await admin.from('meals').insert(row)).error).toBeNull();
    // One typed label number is enough to keep a meal.
    for (const key of ['fiber_g', 'sugar_g', 'added_sugar_g', 'sat_fat_g', 'sodium_mg']) {
      const id = crypto.randomUUID();
      await put(bare(id, { [key]: 0 }));
      expect(await deleteMealIfEmpty(asApp, id)).toBeNull();
      expect([key, await there(id)]).toEqual([key, true]);
    }
    await put(bare(labelled, { sodium_mg: 400 }));
    expect(await deleteMealIfEmpty(asApp, labelled)).toBeNull();
    expect(await there(labelled)).toBe(true);
    const photo = `${wsId}/${me}/${pictured}-${crypto.randomUUID()}`;
    await put(bare(pictured, { photo_path: `${photo}.jpg`, photo_thumb_path: `${photo}-thumb.jpg` }));
    expect(await deleteMealIfEmpty(asApp, pictured)).toBeNull();
    expect(await there(pictured)).toBe(true);

    // A plan meal logged with Log this goes with its food too: its slot is open again.
    const coachEmail = `coach-${email}`;
    const coach = await admin.auth.admin.createUser({ email: coachEmail, password: 'Passw0rd!test', email_confirm: true });
    expect((await admin.from('workspace_members').insert({ workspace_id: wsId, user_id: coach.data.user?.id as string, role: 'owner' })).error).toBeNull();
    const asCoach = createClient(url as string, anon as string, { auth: { persistSession: false } });
    const signedIn = await asCoach.auth.signInWithPassword({ email: coachEmail, password: 'Passw0rd!test' });
    expect(signedIn.error).toBeNull();
    // The coach passed two-step on the website (what the website itself records, here on the local test database).
    const claims = JSON.parse(Buffer.from((signedIn.data.session?.access_token ?? '').split('.')[1] ?? '', 'base64url').toString()) as { session_id: string };
    expect((await admin.from('coach_secure_sessions').insert({ session_id: claims.session_id, user_id: coach.data.user?.id as string, via: 'totp', auth_at: now.toISOString(), expires_at: new Date(Date.now() + 3_600_000).toISOString() })).error).toBeNull();
    const items = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ week: 1, day, slot: 'Lunch', position: 0, kind: 'food', food_version_id: oats, serving_label: 'g', quantity: 100 }));
    const plan = await asCoach.rpc('save_meal_plan', { p_plan: { workspace_id: wsId, name: 'Query test plan', cycle_weeks: 1, items } });
    expect(plan.error).toBeNull();
    const assigned = await asCoach.rpc('assign_meal_plan', { p_plan_id: (plan.data as { plan_id: string }).plan_id, p_client_ids: [me], p_starts_on: today, p_weeks: 1 });
    expect(assigned.error).toBeNull();
    const assignment = await user.from('client_meal_plans').select('id, version_id').single();
    expect(assignment.error).toBeNull();
    const { id: assignmentId, version_id: versionId } = assignment.data as { id: string; version_id: string };
    const weekday = new Date(`${today}T12:00:00Z`).getUTCDay() || 7;
    const planItem = await user.from('meal_plan_items').select('id').eq('version_id', versionId).eq('day', weekday).single();
    expect((await user.rpc('log_planned_item', { p_meal_id: planned, p_assignment_id: assignmentId, p_day: today, p_plan_item_id: (planItem.data as { id: string }).id, p_slot: 'Lunch' })).error).toBeNull();
    const linked = await user.from('meals').select('plan_assignment_id').eq('id', planned).single();
    expect(linked.data).toEqual({ plan_assignment_id: assignmentId });
    expect(await deleteMealIfEmpty(asApp, planned)).toBeNull();
    expect(await there(planned)).toBe(true);
    await removeOne(planned);
    expect(await deleteMealIfEmpty(asApp, planned)).toBeNull();
    expect(await there(planned)).toBe(false);

    // Another client's empty meal is neither seen nor deleted, even by its id and time.
    const other = await admin.auth.admin.createUser({ email: `other-${email}`, password: 'Passw0rd!test', email_confirm: true });
    const otherId = other.data.user?.id as string;
    expect((await admin.from('workspace_members').insert({ workspace_id: wsId, user_id: otherId, role: 'client' })).error).toBeNull();
    await put(bare(theirs, { client_id: otherId }));
    const real = await admin.from('meals').select('updated_at').eq('id', theirs).single();
    expect((await readMealSeen(asApp, theirs)).data).toBeNull();
    expect(await deleteMealIfEmpty(asApp, theirs)).toBeNull();
    expect((await deleteZeroMeal(asApp, theirs, (real.data as { updated_at: string }).updated_at)).error).toBeNull();
    expect((await admin.from('meals').select('id').eq('id', theirs)).data).toHaveLength(1);

    // The old, ambiguous spelling is what failed.
    const ambiguous = await user.from('meal_items').select(`food_version_id, food_versions(${VERSION_COLUMNS}, foods(kind))`).limit(1);
    expect(ambiguous.error?.code).toBe('PGRST201');
  });
});
