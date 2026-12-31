// Server calls for N2 foods on a meal (PR 4): the food-search function and the #382 functions add_meal_items,
// update_meal_item, delete_meal_item and save_custom_food. All of them need a signal: nothing here is queued.
// Rules and numbers live in packages/shared (nutrition/food-client.ts); this file only talks to the server.
import { randomUUID } from 'expo-crypto';
import {
  communityBarcodeKey,
  foodFromVersionRow,
  parseShareResult,
  isValidBarcode,
  pickWorkspaceBarcodeFood,
  parseOpenedFood,
  parseRefRows,
  versionToLog,
  withLabelNumbers,
  type StoredVersion,
  parseSearchHits,
  type CommunityReportReason,
  type FoodHit,
  type FoodRowKind,
  type FoodVersionRow,
  type HiddenItem,
  type HiddenKind,
  type IsoDate,
  type LoggableFood,
  type LoggedItem,
  type MealRef,
  type RefFood,
  type ShareResult,
  isEmptyMeal,
} from '@caltracker/shared';
import { BARCODE_FOODS_SELECT, COMMUNITY_FOOD_SELECT, FAVOURITE_FOODS_SELECT, LABEL_NUMBERS_SELECT, LOGGED_ITEMS_SELECT, MY_FOODS_SELECT, NEWEST_VERSIONS_SELECT, RECENT_FOODS_SELECT, SCANNED_FOODS_SELECT, VERSIONS_BY_ID_SELECT } from './food-queries';
import { functionAnswer } from './function-answer';
import { isNetworkFailure, isNoSignal } from './network-failure';
import { supabase } from './supabase';

/**
 * A food call that failed: `code` is the Postgres or function code, `offline` when the connection failed (drives the retry).
 * `noSignal` is for wording only: true when the request truly did not reach the server (the 20 s timeout, a held read
 * or a gateway page are offline but not noSignal, so the screen says "Couldn't ..." not "No signal").
 */
export class FoodCallError extends Error {
  constructor(
    readonly code: string | null,
    readonly offline: boolean,
    readonly noSignal: boolean = offline,
    /** The server's own sentence for a daily limit; null for everything else. */
    readonly hint: string | null = null,
  ) {
    super(code ?? (offline ? 'offline' : 'failed'));
  }
}

/** True when the server answered with an error of its own, so the call saved nothing (a lost connection has no code). */
export const isRefused = (e: unknown): boolean => e instanceof FoodCallError && !e.offline && !!e.code;

/** The meal a food was sent to is not there any more (or not this person's): nothing was saved. */
export const isMealGone = (e: unknown): boolean => e instanceof FoodCallError && e.code === '42501';

function toError(e: { code?: string | undefined; message?: string; hint?: string | null } | null | undefined): FoodCallError {
  return new FoodCallError(e?.code ?? null, isNetworkFailure(e), isNoSignal(e), e?.code === 'PT429' ? (e.hint ?? null) : null);
}

/** The function's own error code (its body is `{ error: 'food_search_busy' }`), else the HTTP status. */
async function functionCode(error: unknown): Promise<string | null> {
  const answer = await functionAnswer(error);
  if (!answer) return null;
  const code = (answer.body as { error?: unknown } | null)?.error;
  return typeof code === 'string' ? code : String(answer.status);
}

async function callSearch(body: Record<string, unknown>): Promise<unknown> {
  const res = await supabase.functions.invoke<unknown>('food-search', { body });
  const error: unknown = res.error;
  if (error) {
    const code = await functionCode(error);
    throw new FoodCallError(code, code === null && isNetworkFailure(error), code === null && isNoSignal(error));
  }
  return res.data;
}

/** USDA foods matching a name (2 to 60 characters). */
export async function searchFoods(q: string): Promise<FoodHit[]> {
  return parseSearchHits(await callSearch({ action: 'search', q: q.trim() }));
}

const EXTRA_READ_MS = 3000;

/** A read the screen can do without: null on any error, or with no answer in 3 seconds. */
async function extraRead<T>(read: () => Promise<T | null>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), EXTRA_READ_MS);
  });
  try {
    return await Promise.race([read(), late]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Regional (ref) foods for a name, best first; `regions` (country codes) only lifts matching ones, nothing is left out. Never touches USDA. */
export async function searchRefFoods(q: string, regions: readonly string[] | null): Promise<RefFood[]> {
  const { data, error } = await supabase.rpc('search_ref_foods', { p_q: q.trim(), p_regions: regions && regions.length > 0 ? [...regions] : undefined, p_limit: 12 });
  if (error) throw toError(error);
  const foods = parseRefRows(data);
  if (foods.length === 0) return foods;
  // Without these numbers (an error, or no answer in time) the foods still show: sugar, saturated fat and sodium then stay not known, never 0.
  const label = await extraRead(async () => (await supabase.from('food_versions').select(LABEL_NUMBERS_SELECT).in('id', foods.map((f) => f.versionId))).data);
  return label ? withLabelNumbers(foods, label) : foods;
}

/** My food regions (country codes), or null when I never chose one. Only I can read this row. */
export async function fetchMyFoodRegions(userId: string): Promise<string[] | null> {
  const { data, error } = await supabase.from('food_region_prefs').select('regions').eq('user_id', userId).maybeSingle();
  if (error) throw toError(error);
  return data && data.regions.length > 0 ? data.regions : null;
}

/** Saves my food regions (1 to 3 country codes), or clears them with null. Called only when I tap Yes or change the setting. */
export async function saveMyFoodRegions(userId: string, regions: readonly string[] | null): Promise<void> {
  const { error } =
    regions && regions.length > 0
      ? await supabase.from('food_region_prefs').upsert({ user_id: userId, regions: [...regions], updated_at: new Date().toISOString() })
      : await supabase.from('food_region_prefs').delete().eq('user_id', userId);
  if (error) throw toError(error);
}

/** One USDA food, saved on the server (so it has a version to log). */
export async function openFood(fdcId: string): Promise<LoggableFood> {
  const food = parseOpenedFood(await callSearch({ action: 'open', fdcId: Number(fdcId) }));
  if (!food) throw new FoodCallError('upstream_unavailable', false);
  return food;
}


/** A food by barcode (digits only leave the phone), saved on the server so it has a version to log; null when no database knows it. */
export async function lookupBarcode(code: string): Promise<LoggableFood | null> {
  if (!/^[0-9]{8,14}$/.test(code)) throw new FoodCallError('invalid_barcode', false);
  try {
    const food = parseOpenedFood(await callSearch({ action: 'barcode', code }));
    if (!food) throw new FoodCallError('upstream_unavailable', false);
    return food;
  } catch (e) {
    if (e instanceof FoodCallError && e.code === 'not_found') return null;
    throw e;
  }
}


/**
 * A food someone in this workspace saved for the barcode (RLS: my own and the coach pantry; never another workspace or
 * another client). One database read, no external request; null when nobody here saved it.
 */
export async function lookupWorkspaceBarcode(workspaceId: string, me: string | null, code: string): Promise<LoggableFood | null> {
  if (!isValidBarcode(code)) return null;
  const { data, error } = await supabase
    .from('foods')
    .select(BARCODE_FOODS_SELECT)
    .eq('kind', 'custom')
    .eq('workspace_id', workspaceId)
    .eq('barcode', code)
    .is('deleted_at', null)
    .limit(10);
  if (error) throw toError(error);
  return pickWorkspaceBarcodeFood(data, me);
}

/** A food someone chose to share for this barcode (RLS: everyone signed in reads those, minus hidden ones); null when nobody did. */
export async function lookupCommunityBarcode(code: string): Promise<LoggableFood | null> {
  const key = communityBarcodeKey(code);
  if (key === null) return null;
  const { data, error } = await supabase.from('foods').select(COMMUNITY_FOOD_SELECT).eq('kind', 'community').eq('source_id', key).is('deleted_at', null).maybeSingle();
  if (error) throw toError(error);
  const v = data?.food_versions as unknown as FoodVersionRow | null | undefined;
  return v ? foodFromVersionRow(v, 'community', undefined, key) : null;
}

/** One custom food (current version) for editing; null when it is gone or not visible to me. */
export async function fetchCustomFood(foodId: string): Promise<LoggableFood | null> {
  const { data, error } = await supabase.from('foods').select(MY_FOODS_SELECT).eq('id', foodId).eq('kind', 'custom').is('deleted_at', null).maybeSingle();
  if (error) throw toError(error);
  const v = data?.food_versions as unknown as FoodVersionRow | null | undefined;
  return data && v ? { ...foodFromVersionRow(v, 'custom'), ownerId: data.owner_id, barcode: data.barcode } : null;
}

/** save_custom_food returns the new VERSION id, not the food id: look the food up through its version. */
export async function fetchCustomFoodByVersion(versionId: string): Promise<LoggableFood | null> {
  const { data, error } = await supabase.from('food_versions').select('food_id').eq('id', versionId).maybeSingle();
  if (error) throw toError(error);
  return data ? fetchCustomFood(data.food_id) : null;
}

/** The client's own custom foods and the coach's pantry (RLS decides), current version of each, newest first. */
export async function fetchMyFoods(workspaceId: string): Promise<(LoggableFood & { addedAt: string })[]> {
  const { data, error } = await supabase
    .from('foods')
    .select(MY_FOODS_SELECT)
    .eq('kind', 'custom')
    .eq('workspace_id', workspaceId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw toError(error);
  const out: (LoggableFood & { addedAt: string })[] = [];
  for (const row of data) {
    const v = row.food_versions as unknown as FoodVersionRow | null;
    if (v) out.push({ ...foodFromVersionRow(v, 'custom'), addedAt: row.created_at, ownerId: row.owner_id, barcode: row.barcode });
  }
  return out;
}

type RecentFoodRef = { kind: FoodRowKind; source_id: string | null; deleted_at: string | null; food_versions: FoodVersionRow | null };
export type RecentRow = { serving_label: string; quantity: number | string; food_versions: (FoodVersionRow & { foods: RecentFoodRef | null }) | null };

/**
 * Recents from the client's newest items: each food once, at the version it has NOW (an edited custom food re-logs at its new
 * numbers, not the old ones the item was logged with), and foods that were deleted are left out.
 */
export function recentFoodsFrom(rows: RecentRow[]): ListedFood[] {
  const seen = new Set<string>();
  const out: ListedFood[] = [];
  for (const row of rows) {
    const old = row.food_versions;
    if (!old || seen.has(old.food_id)) continue;
    seen.add(old.food_id);
    const f = old.foods;
    if (f?.deleted_at) continue;
    const v = f?.food_versions ?? old;
    out.push({ ...foodFromVersionRow(v, f?.kind ?? 'usda', { servingLabel: row.serving_label, quantity: Number(row.quantity) }, f?.source_id ?? null), dbFoodId: old.food_id });
    if (out.length >= 20) break;
  }
  return out;
}

/** Foods the client logged lately (most recent first, each food once), from their own items. */
export async function fetchRecentFoods(userId: string, workspaceId: string): Promise<ListedFood[]> {
  const { data, error } = await supabase
    .from('meal_items')
    .select(RECENT_FOODS_SELECT)
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .not('food_version_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(60);
  if (error) throw toError(error);
  return recentFoodsFrom(data as unknown as RecentRow[]);
}

type Num = number | string;
export type LoggedRow = {
  id: string;
  meal_id: string;
  position: number;
  name: string;
  serving_label: string;
  quantity: Num;
  kcal: Num;
  protein_g: Num;
  carbs_g: Num;
  fat_g: Num;
  food_version_id: string | null;
  created_at?: string;
  meals: { eaten_at: string; eaten_on: string; meal_type?: string | null } | null;
  food_versions: { food_id: string; foods: { deleted_at: string | null } | null } | null;
};

/**
 * Rows -> the client's logged items for Add food's Recent lists. Each keeps the version it was logged at (re-adding uses
 * it, so the numbers shown are the numbers added); deleted foods and items whose meal is not readable are left out.
 */
export function loggedFoodsFrom(rows: LoggedRow[]): LoggedItem[] {
  const out: LoggedItem[] = [];
  for (const r of rows) {
    const v = r.food_versions;
    if (!v || !r.food_version_id || !r.meals || v.foods?.deleted_at) continue;
    out.push({
      id: r.id,
      versionId: r.food_version_id,
      mealId: r.meal_id,
      position: r.position,
      foodId: v.food_id,
      name: r.name,
      servingLabel: r.serving_label,
      quantity: Number(r.quantity),
      kcal: Number(r.kcal),
      protein: Number(r.protein_g),
      carbs: Number(r.carbs_g),
      fat: Number(r.fat_g),
      eatenOn: r.meals.eaten_on,
      eatenAt: r.meals.eaten_at,
      ...(r.created_at !== undefined ? { loggedAt: r.created_at } : {}),
      mealType: r.meals.meal_type ?? null,
    });
  }
  return out;
}

/** The client's own food items logged since `since` (newest first, up to 400; small rows, no version numbers): Add food's Recent lists. */
export async function fetchLoggedFoods(userId: string, workspaceId: string, since: IsoDate): Promise<LoggedItem[]> {
  const { data, error } = await supabase
    .from('meal_items')
    .select(LOGGED_ITEMS_SELECT)
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .not('food_version_id', 'is', null)
    .gte('created_at', `${since}T00:00:00Z`)
    .order('created_at', { ascending: false })
    .limit(400);
  if (error) throw toError(error);
  return loggedFoodsFrom(data);
}

type VersionByIdRow = FoodVersionRow & { foods: { kind: FoodRowKind; source_id: string | null } | null };

/** One food version (the one a Recent food was logged at), opened at `last`, for its amount step. */
export async function fetchFoodVersion(versionId: string, last: { servingLabel: string; quantity: number }): Promise<ListedFood> {
  const { data, error } = await supabase.from('food_versions').select(VERSIONS_BY_ID_SELECT).eq('id', versionId).single();
  if (error) throw toError(error);
  const v = data as unknown as VersionByIdRow;
  return { ...foodFromVersionRow(v, v.foods?.kind ?? 'usda', last, v.foods?.source_id ?? null), dbFoodId: v.food_id };
}

/**
 * The version to add for each food logged before, in the same order (versionToLog). Never fails and never holds up an add:
 * no answer in 3 seconds, or any error, gives the versions they were logged at.
 */
export async function versionsToLog(list: readonly { versionId: string; servingLabel: string }[]): Promise<string[]> {
  const asLogged = list.map((i) => i.versionId);
  const data: unknown = await extraRead(async () => (await supabase.from('food_versions').select(NEWEST_VERSIONS_SELECT).in('id', [...new Set(asLogged)])).data);
  if (!data) return asLogged;
  const byId = new Map((data as (StoredVersion & { foods: { food_versions: StoredVersion | null } | null })[]).map((r) => [r.id, r]));
  return list.map((i) => {
    const row = byId.get(i.versionId);
    return row ? versionToLog(row, row.foods?.food_versions, i.servingLabel) : i.versionId;
  });
}

/** A food from Recent & frequent, opened at the version that adding it would log. */
export async function fetchFoodToLog(versionId: string, last: { servingLabel: string; quantity: number }): Promise<ListedFood> {
  const [id] = await versionsToLog([{ versionId, servingLabel: last.servingLabel }]);
  return fetchFoodVersion(id ?? versionId, last);
}

type FavouriteRow = {
  serving_label: string;
  quantity: number | string;
  foods: { kind: FoodRowKind; source_id: string | null; deleted_at: string | null; food_versions: FoodVersionRow | null } | null;
};

/** A listed food plus its database food id (to tell the same food apart across lists, whatever its version). */
export type ListedFood = LoggableFood & { dbFoodId: string };

/** The client's favourite foods, newest first, each at its saved serving and amount (`last`). Deleted foods are left out. Only I can read these rows. */
export async function fetchFavouriteFoods(userId: string): Promise<ListedFood[]> {
  const { data, error } = await supabase.from('food_favourites').select(FAVOURITE_FOODS_SELECT).eq('user_id', userId).order('created_at', { ascending: false }).limit(200);
  if (error) throw toError(error);
  const out: ListedFood[] = [];
  for (const row of data as unknown as FavouriteRow[]) {
    const f = row.foods;
    const v = f?.food_versions;
    if (!f || !v || f.deleted_at) continue;
    out.push({ ...foodFromVersionRow(v, f.kind, { servingLabel: row.serving_label, quantity: Number(row.quantity) }, f.source_id), dbFoodId: v.food_id });
  }
  return out;
}

type ScannedRow = { created_at: string; foods: FavouriteRow['foods'] };
/** A scanned food and when it was last scanned. */
export type ScannedFood = ListedFood & { addedAt: string };

/** Foods this person scanned, newest first (Saved > Foods). Deleted foods are left out. Only I can read these rows. */
export async function fetchScannedFoods(userId: string): Promise<ScannedFood[]> {
  const { data, error } = await supabase.from('scanned_foods').select(SCANNED_FOODS_SELECT).eq('user_id', userId).order('created_at', { ascending: false }).limit(200);
  if (error) throw toError(error);
  const out: ScannedFood[] = [];
  for (const row of data as unknown as ScannedRow[]) {
    const f = row.foods;
    const v = f?.food_versions;
    if (!f || !v || f.deleted_at) continue;
    out.push({ ...foodFromVersionRow(v, f.kind, undefined, f.source_id), dbFoodId: v.food_id, addedAt: row.created_at });
  }
  return out;
}

/** Keeps a scanned food in Saved > Foods (scanning it again moves it to the top). */
export async function keepScanned(userId: string, versionId: string): Promise<void> {
  const foodId = await foodIdOfVersion(versionId);
  const { error } = await supabase.from('scanned_foods').upsert({ user_id: userId, food_id: foodId, created_at: new Date().toISOString() });
  if (error) throw toError(error);
}

/**
 * Keeps a scan without ever blocking or failing it: waits at most `waitMs` and swallows every error (offline, a missing
 * table, anything). True only when the food was kept in time.
 */
export async function keepScannedQuietly(userId: string, versionId: string, waitMs = 1000): Promise<boolean> {
  const kept = keepScanned(userId, versionId).then(() => true, () => false);
  return Promise.race([kept, new Promise<boolean>((done) => setTimeout(() => done(false), waitMs))]);
}

/** The scanned list for Saved > Foods; any failure (offline, a missing table) reads as an empty list, never an error. */
export const readScannedQuietly = (userId: string): Promise<ScannedFood[]> => fetchScannedFoods(userId).catch(() => []);

/** What this person removed from the Food lists (hidden_food_items); null when it could not be read (offline, a missing table). */
export async function readHiddenQuietly(userId: string): Promise<HiddenItem[] | null> {
  try {
    const { data, error } = await supabase.from('hidden_food_items').select('kind, item_key, hidden_at').eq('user_id', userId).limit(1000);
    return error ? null : data.map((r) => ({ kind: r.kind as HiddenKind, key: r.item_key, hiddenAt: r.hidden_at }));
  } catch {
    return null;
  }
}

/** Remove: hides one row from one list. Meals, totals and the food itself are untouched. */
export async function hideFoodItem(userId: string, item: HiddenItem): Promise<void> {
  const { error } = await supabase.from('hidden_food_items').upsert({ user_id: userId, kind: item.kind, item_key: item.key, hidden_at: item.hiddenAt });
  if (error) throw toError(error);
}

/** Undo: the row is back in its list. */
export async function unhideFoodItem(userId: string, item: Pick<HiddenItem, 'kind' | 'key'>): Promise<void> {
  const { error } = await supabase.from('hidden_food_items').delete().eq('user_id', userId).eq('kind', item.kind).eq('item_key', item.key);
  if (error) throw toError(error);
}

async function foodIdOfVersion(versionId: string): Promise<string> {
  const { data, error } = await supabase.from('food_versions').select('food_id').eq('id', versionId).single();
  if (error) throw toError(error);
  return data.food_id;
}

/** The serving and amount saved for this food, or null when it is not a favourite. */
export async function fetchFavouriteOf(userId: string, versionId: string): Promise<{ servingLabel: string; quantity: number } | null> {
  const foodId = await foodIdOfVersion(versionId);
  const { data, error } = await supabase.from('food_favourites').select('serving_label, quantity').eq('user_id', userId).eq('food_id', foodId).maybeSingle();
  if (error) throw toError(error);
  return data ? { servingLabel: data.serving_label, quantity: Number(data.quantity) } : null;
}

/** Makes the food a favourite at this serving and amount (saving again changes the saved serving). */
export async function saveFavourite(userId: string, versionId: string, servingLabel: string, quantity: number): Promise<void> {
  const foodId = await foodIdOfVersion(versionId);
  const { error } = await supabase.from('food_favourites').upsert({ user_id: userId, food_id: foodId, serving_label: servingLabel, quantity });
  if (error) throw toError(error);
}

/** The packet weight (grams) this person saved for the food, or null. Server-side, owner-only (user_food_servings). */
export async function readSavedServing(versionId: string): Promise<number | null> {
  const foodId = await foodIdOfVersion(versionId);
  const { data, error } = await supabase.from('user_food_servings').select('grams').eq('food_id', foodId).maybeSingle();
  if (error) throw toError(error);
  return data ? Number(data.grams) : null;
}

/** All the packet servings this person saved, by food id (one read, owner-only), for the quick "+" on Recent / Favourites / Saved. */
export async function fetchSavedPackets(): Promise<Record<string, { label: string; grams: number }>> {
  const { data, error } = await supabase.from('user_food_servings').select('food_id,label,grams').limit(500);
  if (error) throw toError(error);
  return Object.fromEntries((data ?? []).map((r) => [r.food_id, { label: r.label, grams: Number(r.grams) }]));
}

/** Saves (or replaces) the person's own serving for the food; logging then accepts its label. */
export async function saveServing(versionId: string, label: string, grams: number): Promise<void> {
  const foodId = await foodIdOfVersion(versionId);
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) throw toError({ code: '42501' });
  const { error } = await supabase.from('user_food_servings').upsert({ user_id: auth.user.id, food_id: foodId, label, grams, updated_at: new Date().toISOString() });
  if (error) throw toError(error);
}

export async function removeFavourite(userId: string, versionId: string): Promise<void> {
  const foodId = await foodIdOfVersion(versionId);
  const { error } = await supabase.from('food_favourites').delete().eq('user_id', userId).eq('food_id', foodId);
  if (error) throw toError(error);
}

export type MealItem = {
  id: string;
  mealId: string;
  name: string;
  brand: string | null;
  servingLabel: string;
  quantity: number;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  versionId: string | null;
};

const ITEM_COLUMNS = 'id, meal_id, name, brand, serving_label, quantity, grams, kcal, protein_g, carbs_g, fat_g, food_version_id, position';

/** Items of the given meals, in order, grouped by meal id. */
export async function fetchMealItems(mealIds: string[]): Promise<Record<string, MealItem[]>> {
  if (mealIds.length === 0) return {};
  const { data, error } = await supabase.from('meal_items').select(ITEM_COLUMNS).in('meal_id', mealIds).order('position');
  if (error) throw toError(error);
  const out: Record<string, MealItem[]> = {};
  for (const r of data) {
    (out[r.meal_id] ??= []).push({
      id: r.id,
      mealId: r.meal_id,
      name: r.name,
      brand: r.brand,
      servingLabel: r.serving_label,
      quantity: Number(r.quantity),
      grams: Number(r.grams),
      kcal: Number(r.kcal),
      protein: Number(r.protein_g),
      carbs: Number(r.carbs_g),
      fat: Number(r.fat_g),
      versionId: r.food_version_id,
    });
  }
  return out;
}

/** The meals of a day with whether each already holds items (for choosing where an added food goes). */
export async function fetchMealRefs(userId: string, workspaceId: string, day: IsoDate): Promise<MealRef[]> {
  const { data, error } = await supabase
    .from('meals')
    .select('id, eaten_at, meal_type, name, note, calories, protein_g, carbs_g, fat_g, photo_path')
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .eq('eaten_on', day)
    // A fixed order, so a retry after a lost reply picks the same meal as the first try.
    .order('eaten_at')
    .order('id');
  if (error) throw toError(error);
  const items = await fetchMealItems(data.map((m) => m.id));
  return data.map((m) => {
    const hasItems = (items[m.id]?.length ?? 0) > 0;
    const num = (n: number | string | null) => (n === null ? null : Number(n));
    const macros = { calories: num(m.calories), protein: num(m.protein_g), carbs: num(m.carbs_g), fat: num(m.fat_g) };
    // The one shared rule (Manager, 19 Dec): an emptied meal with no name, note or photo takes the next food.
    return { id: m.id, eatenAt: m.eaten_at, mealType: m.meal_type, hasItems, empty: isEmptyMeal({ macros, foodCount: hasItems ? 1 : 0, hasPhoto: m.photo_path !== null, name: m.name, note: m.note }) };
  });
}

/** `key`: one uuid per add, kept across retries, so a repeat after a lost reply adds the food only once (meal_items.client_key). */
/** `recipe`: `versionId` is a recipe version (the item is logged as servings of that recipe). */
export type NewItem = { versionId: string; servingLabel: string; quantity: number; key?: string; recipe?: boolean };

/**
 * Adds a food to a meal. With `existingMealId` it joins that meal; otherwise one server call makes the meal and its
 * item in a single transaction (all four numbers start at 0, the database sums the items into it), so a dropped
 * connection can never leave an empty meal behind.
 */
/** Where a food goes. `newMealId`: the id the new meal gets; the same id sent again finds that meal instead of making another. */
export type AddTarget = { mealId: string } | { workspaceId: string; eatenAt: string; eatenOn: IsoDate; newMealId?: string };

export async function addFoodToMeal(
  target: AddTarget,
  item: NewItem | readonly NewItem[],
): Promise<string> {
  // Several foods (a logged meal's "Add all") go in one call: all of them or none.
  const list: readonly NewItem[] = Array.isArray(item) ? item : [item as NewItem];
  const items = list.map((i) => ({ ...(i.recipe ? { recipe_version_id: i.versionId } : { food_version_id: i.versionId }), serving_label: i.servingLabel, quantity: i.quantity, ...(i.key ? { client_key: i.key } : {}) }));
  if ('mealId' in target) {
    const { error } = await supabase.rpc('add_meal_items', { p_meal_id: target.mealId, p_items: items });
    if (error) throw toError(error);
    return target.mealId;
  }
  const mealId = target.newMealId ?? randomUUID();
  const { error } = await supabase.rpc('add_food_to_new_meal', {
    p_meal_id: mealId,
    p_workspace_id: target.workspaceId,
    p_eaten_at: target.eatenAt,
    p_eaten_on: target.eatenOn,
    p_items: items,
  });
  if (error) throw toError(error);
  return mealId;
}

export async function updateMealItem(itemId: string, quantity: number, servingLabel: string): Promise<void> {
  const { error } = await supabase.rpc('update_meal_item', { p_item_id: itemId, p_quantity: quantity, p_serving_label: servingLabel });
  if (error) throw toError(error);
}

/** The id of the item an add with this key made in that meal (null when it is gone), for undoing that exact add. */
export async function findItemIdByKey(mealId: string, key: string): Promise<string | null> {
  const { data, error } = await supabase.from('meal_items').select('id').eq('meal_id', mealId).eq('client_key', key).maybeSingle();
  if (error) throw toError(error);
  return data?.id ?? null;
}

export async function deleteMealItem(itemId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_meal_item', { p_item_id: itemId });
  if (error) throw toError(error);
}

/** Saves a custom food (payload from customFoodPayload) and returns its current version id. */
export async function saveCustomFood(food: Record<string, unknown>): Promise<string> {
  const { data, error } = await supabase.rpc('save_custom_food', { p_food: food as never });
  if (error) throw toError(error);
  return data;
}

/** Saves my own food and, with `share`, offers it to everyone who scans its barcode; the server checks it and says what happened. */
export async function saveSharedFood(food: Record<string, unknown>, share: boolean): Promise<ShareResult> {
  const { data, error } = await supabase.rpc('save_shared_food', { p_food: food as never, p_share: share });
  if (error) throw toError(error);
  const r = parseShareResult(data);
  if (!r) throw new FoodCallError(null, false);
  return r;
}

/** Says a shared food is wrong. One per person per food: a second one changes nothing. */
export async function reportCommunityFood(versionId: string, reason: CommunityReportReason): Promise<void> {
  const { error } = await supabase.rpc('report_community_food', { p_version_id: versionId, p_reason: reason });
  if (error) throw toError(error);
}
