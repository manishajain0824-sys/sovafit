// Server calls for the Food tab. RLS limits reads to the signed-in client's own meals and targets while they are a
// client of the workspace; writes are their own meals, and their own goal through set_my_nutrition_goal (the coach is told).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MEAL_PHOTO_BUCKET, isAlreadyUploaded, type CoachMeal, type Database, type HistoryMeal, type IsoDate, type MacroTargets } from '@caltracker/shared';
import { CLIENT_PAUSED_MESSAGE } from '@caltracker/shared';
import { hasSession } from './has-session';
import { isPausedRefusal, reportPausedRefusal } from './access';
import { confirmPaused } from './access-check';
import { fetchCoachMeals } from './coach-meals-api';
import { HISTORY_COLUMNS, labelOf, nutrientsOfRow, toHistoryMeal, type LabelRow } from './coach-meals-map';
import { foodCachePrefix } from './device-cache-keys';
import { deleteMealIfEmpty } from './food-queries';
import { createWriteChain, emptyFoodCache, parseFoodCache, withCoachMeals, withDay, withHistory, withTargets, type FoodCache } from './food-logic';
import { asStoredMealType, type FoodOp, type MealRecord } from './food-queue';
import { isStorageSignedOut, isNetworkFailure, isNoSignal } from './network-failure';
import { OutboxSendError } from './outbox';
import { sendFoodOpWith, type FoodBackend } from './food-send';
import { photoUri } from './outbox-files';
import { supabase } from './supabase';

type MealRow = Database['public']['Tables']['meals']['Row'];

export const FOOD_LOAD_FAILED = "Couldn't load your meals. Pull down to try again.";
export const MEAL_COLUMNS =
  'id, workspace_id, eaten_at, eaten_on, name, note, calories, protein_g, carbs_g, fat_g, photo_path, photo_thumb_path, photo_width, photo_height, coach_meal_id, meal_type, sugar_g, added_sugar_g, fiber_g, sat_fat_g, sodium_mg, meal_items(name, position, kcal, sugar_g, added_sugar_g, fiber_g, sat_fat_g, sodium_mg)';
const SIGNED_URL_SECONDS = 3600;

const cacheKey = (userId: string, workspaceId: string) => `${foodCachePrefix(userId)}${workspaceId}`;

const num = (v: number | string | null): number | null => (v === null ? null : Number(v));

export function toMealRecord(r: Pick<MealRow, 'id' | 'workspace_id' | 'eaten_at' | 'eaten_on' | 'name' | 'note' | 'calories' | 'protein_g' | 'carbs_g' | 'fat_g' | 'photo_path' | 'photo_thumb_path' | 'photo_width' | 'photo_height' | 'coach_meal_id' | 'meal_type'> & LabelRow & { meal_items?: ({ name: string; position: number; kcal?: number | string | null } & LabelRow)[] | null }): MealRecord {
  // Only a typed meal has numbers of its own (an edit can stop them fitting); a meal of foods gets them from its foods.
  const label = r.meal_items?.length === 0 ? labelOf(r) : undefined;
  return {
    id: r.id,
    workspaceId: r.workspace_id,
    eatenAt: r.eaten_at,
    eatenOn: r.eaten_on,
    name: r.name,
    note: r.note,
    macros: { calories: num(r.calories), protein: num(r.protein_g), carbs: num(r.carbs_g), fat: num(r.fat_g) },
    ...(label ? { label } : {}),
    photo:
      r.photo_path && r.photo_thumb_path
        ? { path: r.photo_path, thumbPath: r.photo_thumb_path, width: r.photo_width ?? 0, height: r.photo_height ?? 0 }
        : null,
    coachMealId: r.coach_meal_id,
    ...(r.meal_items ? { hasItems: r.meal_items.length > 0, ...(() => {
          const items = [...r.meal_items].sort((a, b) => a.position - b.position);
          return { foodNames: items.map((i) => i.name.trim()), foodKcals: items.map((i) => (i.kcal === undefined || i.kcal === null ? null : Number(i.kcal))) };
        })(), nutrients: nutrientsOfRow(r, r.meal_items) } : {}),
    mealType: asStoredMealType(r.meal_type),
  };
}

export async function readFoodCache(userId: string, workspaceId: string): Promise<FoodCache> {
  try {
    return parseFoodCache(await AsyncStorage.getItem(cacheKey(userId, workspaceId)));
  } catch {
    return emptyFoodCache();
  }
}

// Audit 4: every change to the copy reads, changes and writes it one after another (overlapping ones lost updates).
const cacheWrites = createWriteChain();

function writeCache(userId: string, workspaceId: string, change: (c: FoodCache) => FoodCache): Promise<void> {
  return cacheWrites(async () => {
    try {
      const next = change(await readFoodCache(userId, workspaceId));
      await AsyncStorage.setItem(cacheKey(userId, workspaceId), JSON.stringify(next));
    } catch {
      // the cache is a convenience
    }
  });
}

/** Keeps a day's meals on the phone; called only by the read that lands (audit 3: a stale read must not write the copy). */
export function keepDayCopy(userId: string, workspaceId: string, day: IsoDate, meals: MealRecord[]): Promise<void> {
  return writeCache(userId, workspaceId, (c) => withDay(c, day, meals));
}

/** The client's meals on one of their days (the caller keeps the copy with keepDayCopy). */
export async function fetchMealsOn(userId: string, workspaceId: string, day: IsoDate): Promise<MealRecord[]> {
  const { data, error } = await supabase
    .from('meals')
    .select(MEAL_COLUMNS)
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .eq('eaten_on', day)
    .order('eaten_at');
  if (error) throw new Error(FOOD_LOAD_FAILED);
  return data.map(toMealRecord);
}

/** The client's meals since a day (newest first, at most 1000), for search and "log again"; kept on the phone. */
export async function fetchMealHistory(userId: string, workspaceId: string, since: IsoDate): Promise<HistoryMeal[]> {
  const { data, error } = await supabase
    .from('meals')
    .select(HISTORY_COLUMNS)
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .gte('eaten_on', since)
    .order('eaten_at', { ascending: false })
    .limit(1000);
  if (error) throw new Error(FOOD_LOAD_FAILED);
  const history = data.map(toHistoryMeal);
  await writeCache(userId, workspaceId, (c) => withHistory(c, history));
  return history;
}

/** The coach's live shared meals, kept on the phone so Recipes from <coach> works offline. */
export async function fetchCoachMealsCached(userId: string, workspaceId: string): Promise<CoachMeal[]> {
  const meals = await fetchCoachMeals(workspaceId);
  await writeCache(userId, workspaceId, (c) => withCoachMeals(c, meals));
  return meals;
}

/** The coach's targets for the client (null when none are set), and keeps a copy on the phone. */
export async function fetchTargets(userId: string, workspaceId: string): Promise<MacroTargets | null> {
  const { data, error } = await supabase
    .from('nutrition_targets')
    .select('calories, protein_g, carbs_g, fat_g')
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (error) throw new Error(FOOD_LOAD_FAILED);
  const targets = data ? { calories: num(data.calories), protein: num(data.protein_g), carbs: num(data.carbs_g), fat: num(data.fat_g) } : null;
  await writeCache(userId, workspaceId, (c) => withTargets(c, targets));
  return targets;
}

/** Short-lived links to stored photos, by path. Missing ones are left out (the thumbnail placeholder shows). */
export async function mealPhotoUrls(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await supabase.storage.from(MEAL_PHOTO_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
  if (error || !data) return {};
  const out: Record<string, string> = {};
  for (const item of data) if (item.path && item.signedUrl) out[item.path] = item.signedUrl;
  return out;
}

async function upload(path: string, uri: string, contentType: string): Promise<void> {
  let body: ArrayBuffer;
  try {
    body = await (await fetch(uri)).arrayBuffer();
  } catch {
    throw new OutboxSendError('photo', "Couldn't read the photo. Please log the meal again.");
  }
  const { error } = await supabase.storage.from(MEAL_PHOTO_BUCKET).upload(path, body, { contentType, upsert: false });
  // A repeat finds the file already there: each photo has its own name, so that is this same photo.
  if (error && !isAlreadyUploaded(error)) {
    if (isNetworkFailure(error) || isStorageSignedOut(error, await hasSession())) throw new OutboxSendError('network', error.message);
    // Coach billing: the coach paused this account. The photo waits like no signal (never dropped).
    if (isPausedRefusal(error)) {
      reportPausedRefusal();
      throw new OutboxSendError('network', CLIENT_PAUSED_MESSAGE);
    }
    // Storage refuses a paused client's upload without saying why: ask, and wait (auto-send) if that is the reason.
    if (await confirmPaused()) throw new OutboxSendError('network', CLIENT_PAUSED_MESSAGE);
    throw new OutboxSendError('photo', "Couldn't upload the photo. Please try again.");
  }
}

const backend: FoodBackend = {
  async deleteMeal(id) {
    const { error, status } = await supabase.from('meals').delete().eq('id', id);
    return error && { ...error, status };
  },
  deleteMealIfEmpty: (id) => deleteMealIfEmpty(supabase, id),
  async insertMeal(row) {
    // client_id: the writer when the queue names one (the database accepts only the caller's own id); otherwise the
    // database fills it in from the session.
    const { error, status } = await supabase.from('meals').insert(row);
    return error && { ...error, status };
  },
  async updateMeal(id, fields) {
    const { data, error, status } = await supabase.from('meals').update(fields).eq('id', id).select('id');
    return { error: error && { ...error, status }, rows: data?.length ?? 0 };
  },
  upload: (path, localValue, contentType) => upload(path, photoUri(localValue), contentType),
  async removeQuietly(paths) {
    if (paths.length === 0) return;
    try {
      await supabase.storage.from(MEAL_PHOTO_BUCKET).remove(paths);
    } catch {
      // best effort: a file left behind is private and harmless
    }
  },
};

/** Sends one queued operation (see food-send.ts). Safe to repeat. Throws OutboxSendError. */
export const sendFoodOp = (op: FoodOp, writerHere?: () => boolean, writer?: string): Promise<void> => sendFoodOpWith(backend, op, writerHere, writer);

/** The client's active goal, the floor the coach set, and the coach's own last numbers (for "Coach: 202 g"). */
export type MyGoal = {
  active: { calories: number; protein: number; carbs: number; fat: number } | null;
  floor: number | null;
  coach: { calories: number | null; protein: number | null; carbs: number | null; fat: number | null } | null;
};

export async function fetchMyGoal(userId: string, workspaceId: string): Promise<MyGoal> {
  const [targets, coach] = await Promise.all([
    supabase.from('nutrition_targets').select('calories, protein_g, carbs_g, fat_g, min_calories').eq('client_id', userId).eq('workspace_id', workspaceId).maybeSingle(),
    supabase
      .from('nutrition_goal_changes')
      .select('new_calories, new_protein_g, new_carbs_g, new_fat_g')
      .eq('client_id', userId)
      .eq('workspace_id', workspaceId)
      .eq('changed_by_role', 'coach')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (targets.error || coach.error) throw new Error("Couldn't load your goals. Pull down to try again.");
  const t = targets.data;
  return {
    active:
      t && t.calories !== null
        ? { calories: Number(t.calories), protein: Math.round(num(t.protein_g) ?? 0), carbs: Math.round(num(t.carbs_g) ?? 0), fat: Math.round(num(t.fat_g) ?? 0) }
        : null,
    floor: t ? num(t.min_calories) : null,
    coach: coach.data
      ? { calories: num(coach.data.new_calories), protein: num(coach.data.new_protein_g), carbs: num(coach.data.new_carbs_g), fat: num(coach.data.new_fat_g) }
      : null,
  };
}

/** Saves the client's own goal (their coach is told). Throws a message to show: below the floor, offline, or failed. */
export async function saveMyGoal(workspaceId: string, goal: { calories: number; protein: number; carbs: number; fat: number }, note: string): Promise<void> {
  const { error } = await supabase.rpc('set_my_nutrition_goal', {
    p_workspace_id: workspaceId,
    p_calories: goal.calories,
    p_protein_g: goal.protein,
    p_carbs_g: goal.carbs,
    p_fat_g: goal.fat,
    p_note: note.trim(),
  });
  if (!error) return;
  if (error.hint === 'below_floor') throw new Error(error.message);
  if (isNoSignal(error)) throw new Error('No connection. Try again when you have signal.');
  throw new Error("Couldn't save your goals. Please try again.");
}

/** Who set the active goal: the client (with the coach's own last calories, for "coach set 1,850") or the coach. */
export type GoalSource = { byClient: boolean; coachCalories: number | null };

export async function fetchGoalSource(userId: string, workspaceId: string): Promise<GoalSource> {
  const base = () => supabase.from('nutrition_goal_changes').select('changed_by_role, new_calories').eq('client_id', userId).eq('workspace_id', workspaceId);
  const [last, coach] = await Promise.all([
    base().order('created_at', { ascending: false }).limit(1).maybeSingle(),
    base().eq('changed_by_role', 'coach').order('created_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (last.error || coach.error) throw new Error(FOOD_LOAD_FAILED);
  return { byClient: last.data?.changed_by_role === 'client', coachCalories: coach.data ? num(coach.data.new_calories) : null };
}
