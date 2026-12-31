// The shopping lists as last read, kept in memory and shared: the Shopping list screen, the list button's count and the
// recipe page all see the same copy, so a change on one shows on the others and a page does not read the week again.
import { useCallback, useSyncExternalStore } from 'react';
import {
  listShoppingLines,
  localToday,
  openCount,
  openingList,
  recipeEntryKeys,
  recipeListTarget,
  shoppingWeek,
  type EntryBookRef,
  type IsoDate,
  type ShoppingLine,
  type ShoppingMeal,
  type ShoppingRecipe,
} from '@caltracker/shared';
import { FoodCallError } from './food-items-api';
import { fetchRecipeBook } from './meal-plan-api';
import * as api from './shopping-api';
import { shoppingSources, weekShoppingMeals, type ShoppingItemRow, type ShoppingListRow } from './shopping-logic';

export type ShoppingData = {
  monday: IsoDate;
  /** The week has a meal plan. */
  hasPlan: boolean;
  /** The meals on the Plan list, per day. */
  planDays: ShoppingMeal[][];
  coachMeals: Record<string, string>;
  /** Recipe versions of the plan and of the added recipes. */
  versions: Record<string, ShoppingRecipe>;
  book: EntryBookRef[];
  /** The recipes the client added, per list. */
  entries: api.ListRecipe[];
  lists: ShoppingListRow[];
  items: ShoppingItemRow[];
  /** Ingredient names of the week's recipes ("From your recipes"). */
  recipeNames: string[];
};

export type ShoppingSnapshot = {
  key: string | null;
  data: ShoppingData | null;
  status: 'loading' | 'ready' | 'offline' | 'failed';
  /** The last read failed for want of a signal while something was already shown. */
  offline: boolean;
  readAt: number;
};

/** A copy older than this is read again by the pages that only show the count or the button. */
const MAX_AGE_MS = 5 * 60 * 1000;
const EMPTY: ShoppingSnapshot = { key: null, data: null, status: 'loading', offline: false, readAt: 0 };

let state: ShoppingSnapshot = EMPTY;
const listeners = new Set<() => void>();
/** The read in flight; an older one that finishes later is dropped. */
let latest: Promise<void> = Promise.resolve();
let reads = 0;
/** The key being read now, so a second caller waits for that read instead of starting its own. */
let reading: string | null = null;
/** Counts changes, so a read that started before one is made again. */
let writes = 0;

function set(next: ShoppingSnapshot): void {
  state = next;
  listeners.forEach((l) => l());
}

function subscribe(changed: () => void): () => void {
  listeners.add(changed);
  return () => listeners.delete(changed);
}

/** Per person, workspace and shopping week: nothing of another is ever shown. */
export const shoppingKey = (userId: string, workspaceId: string): string => `${userId}|${workspaceId}|${shoppingWeek(localToday())}`;

/** The copy for `key`, or an empty one while there is none. */
export function useShoppingSnapshot(key: string | null): ShoppingSnapshot {
  const snap = useSyncExternalStore(subscribe, useCallback(() => state, []));
  return snap.key === key ? snap : EMPTY;
}

export function resetShoppingStore(): void {
  reads += 1;
  state = EMPTY;
  latest = Promise.resolve();
  reading = null;
}

/** Changes the copy after something was saved (or before, to be put back when the save fails). */
export function updateShopping(key: string, change: (d: ShoppingData) => ShoppingData): void {
  if (state.key !== key || !state.data) return;
  writes += 1;
  set({ ...state, data: change(state.data) });
}

/** What to show when a read or change did not work. */
export const shoppingErrorText = (e: unknown): string =>
  e instanceof FoodCallError && e.noSignal ? 'No signal. Try again when you are back online.' : e instanceof FoodCallError && e.code === '54000' ? 'That is the most a list or the lists can hold (200 items, 20 lists).' : "Couldn't save that change. Please try again.";

async function read(userId: string, workspaceId: string): Promise<ShoppingData> {
  const monday = shoppingWeek(localToday());
  const [plan, mine] = await Promise.all([api.fetchWeekPlan(userId, workspaceId, monday), api.fetchMyLists(userId, workspaceId, monday)]);
  let planDays: ShoppingMeal[][] = [];
  let sources: Awaited<ReturnType<typeof api.fetchShoppingSources>> = { recipes: {}, coachMeals: {} };
  if (plan) {
    const picks = plan.choices.some((c) => c.kind === 'pick');
    const book = picks ? await fetchRecipeBook(plan.assignment.id) : [];
    planDays = weekShoppingMeals(plan, monday, book);
    const src = shoppingSources(planDays);
    sources = await api.fetchShoppingSources(src.versionIds, src.coachMealIds);
  }
  // Added recipes are read by their own ids: a client without a meal plan has them too.
  const added = await api.fetchListRecipes(mine.lists.map((l) => l.id));
  return {
    monday,
    hasPlan: plan !== null,
    planDays,
    coachMeals: sources.coachMeals,
    versions: { ...sources.recipes, ...added.versions },
    book: added.book,
    entries: added.entries,
    lists: mine.lists,
    items: mine.items,
    recipeNames: Object.values(sources.recipes).flatMap((r) => r.ingredients.map((i) => i.name)),
  };
}

/** Reads everything again. Failing keeps what was read before. */
export function loadShopping(userId: string, workspaceId: string): Promise<void> {
  const key = shoppingKey(userId, workspaceId);
  if (state.key !== key) set({ ...EMPTY, key });
  const mine = ++reads;
  reading = key;
  latest = (async () => {
    try {
      let data: ShoppingData;
      let before: number;
      do {
        before = writes;
        data = await read(userId, workspaceId);
      } while (before !== writes && mine === reads);
      if (mine !== reads) return latest;
      reading = null;
      set({ key, data, status: 'ready', offline: false, readAt: Date.now() });
    } catch (e) {
      if (mine !== reads) return latest;
      reading = null;
      const off = e instanceof FoodCallError && e.noSignal;
      set(state.data ? { ...state, offline: off } : { ...state, status: off ? 'offline' : 'failed' });
    }
  })();
  return latest;
}

/** Reads only when there is no copy yet, or it is old; a read already on its way is waited for. */
export function ensureShopping(userId: string, workspaceId: string): Promise<void> {
  const key = shoppingKey(userId, workspaceId);
  const fresh = state.key === key && state.data !== null && Date.now() - state.readAt < MAX_AGE_MS;
  if (fresh) return Promise.resolve();
  return reading === key ? latest : loadShopping(userId, workspaceId);
}

/** The id of a list's saved row: 'plan' is this week's Plan list, which may not have one yet. */
export function savedListId(data: ShoppingData, pick: string): string | null {
  return pick === 'plan' ? (data.lists.find((l) => l.kind === 'plan' && l.week_start === data.monday)?.id ?? null) : pick;
}

/** The worked-out lines of the Plan list or an own list: the plan's meals and the added recipes. */
export function linesOf(data: ShoppingData, pick: string): ShoppingLine[] {
  const listId = savedListId(data, pick);
  return listShoppingLines(pick === 'plan' ? data.planDays : [], data.entries.filter((e) => e.listId === listId), data.book, data.versions, data.coachMeals);
}

export const openingPick = (data: ShoppingData): string => openingList(data.hasPlan, data.lists, data.entries, data.items);

/** Still to buy on the list the Shopping list screen opens first. */
export function openCountOf(data: ShoppingData): number {
  const pick = openingPick(data);
  const listId = savedListId(data, pick);
  return openCount(linesOf(data, pick), data.items.filter((i) => i.list_id === listId));
}

/** The servings of a recipe on the list it would be added to, or null when it is not there. */
export function savedServingsOf(data: ShoppingData, recipeId: string): number | null {
  const target = recipeListTarget(data.hasPlan, data.lists);
  const listId = target.kind === 'plan' ? savedListId(data, 'plan') : target.kind === 'own' ? target.listId : null;
  return data.entries.find((e) => e.listId === listId && e.recipeId === recipeId)?.servings ?? null;
}

const withList = (key: string, list: ShoppingListRow): string => {
  updateShopping(key, (d) => (d.lists.some((l) => l.id === list.id) ? d : { ...d, lists: [...d.lists, list] }));
  return list.id;
};

/**
 * Puts a recipe on the client's list at `servings` (replacing what was there): this week's Plan list with a meal plan,
 * else the first own list, made as "My list" when there is none. The ticks of its lines are cleared with it.
 * `ingredients`: how many lines the recipe has.
 */
export async function addRecipeToList(userId: string, workspaceId: string, recipeId: string, servings: number): Promise<{ ingredients: number }> {
  const key = shoppingKey(userId, workspaceId);
  await ensureShopping(userId, workspaceId);
  const data = state.key === key ? state.data : null;
  if (!data) throw new FoodCallError(null, state.status === 'offline');
  // Read the recipe as it is now, so the right ticks are cleared.
  const now = await api.fetchEntryRecipes([recipeId]);
  if (now.book.length === 0) throw new FoodCallError(null, false);
  const untick = recipeEntryKeys({ recipeId, servings }, now.book, now.versions);
  const target = recipeListTarget(data.hasPlan, data.lists);
  const listId =
    target.kind === 'own'
      ? target.listId
      : target.kind === 'plan'
        ? (savedListId(data, 'plan') ?? withList(key, await api.ensurePlanList(userId, workspaceId, data.monday)))
        : withList(key, await api.createList(userId, workspaceId, target.name));
  await api.setListRecipe(listId, recipeId, servings, untick);
  updateShopping(key, (d) => ({
    ...d,
    entries: [...d.entries.filter((e) => e.listId !== listId || e.recipeId !== recipeId), { listId, recipeId, servings }],
    book: [...d.book.filter((b) => b.recipeId !== recipeId), ...now.book],
    versions: { ...d.versions, ...now.versions },
    items: d.items.filter((i) => i.list_id !== listId || i.source !== 'plan' || !untick.includes(i.plan_key ?? '')),
  }));
  return { ingredients: untick.length };
}

export async function removeRecipeFromList(key: string, listId: string, recipeId: string): Promise<void> {
  await api.removeListRecipe(listId, recipeId);
  updateShopping(key, (d) => ({ ...d, entries: d.entries.filter((e) => e.listId !== listId || e.recipeId !== recipeId) }));
}
