// The same meal shown once (MJ, 24 Dec): which logged meals are one meal at different sizes, for Logged meals and Meals you
// logged. The database says how much was logged the first time (first_meal_amounts); its last answer is kept on the phone
// for no signal. The matching itself is in packages/shared (meal-once.ts). Pure parts are unit tested.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MEALS_ASKED_MAX, addDays, mealAmounts, mealSizes, readLoggedAmounts, type HistoryMeal, type IsoDate, type LoggedAmount, type LoggedItem, type MealSearchItem, type MealSize } from '@caltracker/shared';
import { isSignedInAs } from './me';
import { isWholeMeal } from './serving-sheet';
import { supabase } from './supabase';

/** `caltracker.mealSizes.<userId>.<workspaceId>`: forgotten on Sign out, like every copy. */
export const mealSizesKey = (userId: string, workspaceId: string) => `caltracker.mealSizes.${userId}.${workspaceId}`;

/** The meals to ask about: the newest of each Logged meals row, and the ones Meals you logged can show. Newest first. */
export function mealsToAsk(items: readonly MealSearchItem[], logged: readonly LoggedItem[] | null, today: IsoDate): string[] {
  const at = new Map<string, string>();
  for (const i of items) if (i.source === 'own' && i.lastMealId) at.set(i.lastMealId, i.lastEatenAt ?? '');
  const from = addDays(today, -27);
  for (const f of logged ?? []) if (f.eatenOn >= from) at.set(f.mealId, f.eatenAt);
  return [...at].sort((a, b) => Date.parse(b[1]) - Date.parse(a[1])).slice(0, MEALS_ASKED_MAX).map(([id]) => id);
}

/** The size of every meal: from the answer, else from the foods the phone holds (only for a meal it holds in full). */
export function sizesOfMeals(answer: readonly LoggedAmount[] | null, logged: readonly LoggedItem[] | null, history: readonly HistoryMeal[]): Map<string, MealSize> {
  const byMeal = new Map<string, LoggedItem[]>();
  for (const f of logged ?? []) byMeal.set(f.mealId, [...(byMeal.get(f.mealId) ?? []), f]);
  const kcal = new Map(history.map((h) => [h.id, h.macros.calories]));
  const whole = [...byMeal].filter(([id, foods]) => isWholeMeal(foods, kcal.get(id) ?? null));
  return mealSizes(answer, whole.map(([mealId, foods]) => ({ mealId, loggedAt: foods[0].loggedAt ?? foods[0].eatenAt, items: mealAmounts(foods) })));
}

/** The answer kept from last time, or null. */
export async function readKeptAmounts(userId: string, workspaceId: string): Promise<LoggedAmount[] | null> {
  try {
    const raw = await AsyncStorage.getItem(mealSizesKey(userId, workspaceId));
    return raw ? readLoggedAmounts(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** The first amounts of these meals, kept for no signal; null when they could not be read (no signal, an older server). */
export async function fetchLoggedAmounts(userId: string, workspaceId: string, mealIds: string[]): Promise<LoggedAmount[] | null> {
  try {
    const { data, error } = await supabase.rpc('first_meal_amounts', { p_meal_ids: mealIds });
    const amounts = error ? null : readLoggedAmounts(data);
    if (amounts && isSignedInAs(userId)) await AsyncStorage.setItem(mealSizesKey(userId, workspaceId), JSON.stringify(data)).catch(() => undefined);
    return amounts;
  } catch {
    return null;
  }
}
