// Add food › Recent: + on a food and "Add all N" on a logged meal, and the logged-meal picker's button. Several foods go to
// the chosen meal and day in one call (add_meal_items: all or none, at most MEAL_ITEMS_MAX per meal). Unit tested in
// quick-add.test.ts with the server calls injected.
import { MEAL_ITEMS_MAX } from '@caltracker/shared';
import { addFoodToDayWithRetry, type AddFoodDeps } from './add-food-flow';
import { editMealFor, type FoodTarget } from './food-target';
import type { NewItem } from './food-items-api';
import type { MealBoxAt, MealNumbers } from './serving-sheet';

/** `recipe`: `versionId` is a recipe version. `rowFoodId`: the food of the row that was tapped (the same at every version of it), when the row has one. */
export type QuickItem = Omit<NewItem, 'key'> & { rowFoodId?: string };
/** A food from the serving box, with the food id of the row it was opened from. */
export const fromRow = (item: QuickItem, rowFoodId: string | undefined): QuickItem => (rowFoodId ? { ...item, rowFoodId } : item);
/**
 * What an add's key is kept by: the food of the row at its amount. Never a version of it when the row's food is known:
 * the box can open at another version the second time (the look-up for a newer one answered this time), and the row
 * itself changes version when a save that landed at a newer one is read back after its reply was lost. A new key in
 * either case would save the food twice. Another amount is another add; a row without a food id goes by its version.
 */
export const addKeyAt = (i: QuickItem): string => `${i.rowFoodId ?? i.versionId}|${i.servingLabel}|${i.quantity}`;

/** More foods than one meal holds: nothing was sent. */
export class QuickAddTooMany extends Error {
  constructor() {
    super(`A meal holds up to ${MEAL_ITEMS_MAX} foods. Open the meal and untick some.`);
  }
}

/**
 * Adds that were sent and never confirmed: the server may have saved them and only the reply was lost. Noted per
 * workspace, day, meal and source (the past meal and the row: a row can show a newer meal later), whatever the amount and
 * whichever screen sent it. Kept while the app runs (not only while the screen is open); closing the app forgets them.
 */
export const unsureAdds = new Set<string>();
/** The keys of past meals' foods still to be confirmed (quickAddFoods' `keys`), shared by the serving box and the one-by-one list. */
export const mealAddKeys: Record<string, string> = {};
export type UnsureAdd = { notes: Set<string>; ids: readonly string[] };
export const unsureIds = (workspaceId: string, target: FoodTarget, sources: readonly string[]) => sources.map((s) => `${workspaceId}|${target.day}|${target.meal}|${s}`);
export const isUnsure = (u: UnsureAdd) => u.ids.some((id) => u.notes.has(id));

export type QuickAddDeps = AddFoodDeps & { isTransient: (e: unknown) => boolean; /** The server answered with an error, so this try saved nothing. */ isRefused?: (e: unknown) => boolean; newKey: () => string; /** The version to log for each food, in order: a food logged before may have a corrected version (the row's own version when there is none). */ versionsToLog: (list: readonly QuickItem[]) => Promise<string[]>; /** The keys the foods went in with, once they are in: Undo removes exactly those. */ onAdded?: (keys: string[]) => void; wait?: (ms: number) => Promise<void>; /** Notes that the foods were sent, until they are known to be in (unsureAdds). */ unsure?: UnsureAdd };

/**
 * Adds `list` to the target meal and day; returns the meal id (null when the list is empty). Each food carries a key that
 * is kept in `keys` until the add succeeds, so Try again (or the automatic retry) after a lost reply adds nothing twice;
 * after a success the keys are dropped, so adding the same row again later is a new add. A key belongs to the food at its
 * amount under every one of `sources`, so any one of them finds it again, also when other foods were unticked in between.
 * The keys go by the version on the row, so they stay the same if a retry picks another version to log (`versionsToLog`).
 */
export async function quickAddFoods(deps: QuickAddDeps, target: FoodTarget, sources: readonly string[], list: readonly QuickItem[], keys: Record<string, string>): Promise<string | null> {
  if (list.length === 0) return null;
  if (list.length > MEAL_ITEMS_MAX) throw new QuickAddTooMany();
  const same = new Map<string, number>(); // the same food at the same amount can be in a meal twice
  // Read before the wait: closing Edit meal meanwhile must not send the food to another meal of that type.
  const edited = editMealFor(target.meal, target.day);
  const versions = await deps.versionsToLog(list);
  const items: NewItem[] = list.map((i, n) => {
    const food = addKeyAt(i);
    const nth = same.get(food) ?? 0;
    same.set(food, nth + 1);
    const own = unsureIds(deps.workspaceId, target, sources).map((s) => `${s}|${food}|${nth}`);
    const key = own.map((id) => keys[id]).find((k) => k !== undefined) ?? deps.newKey();
    for (const id of own) keys[id] = key;
    return { versionId: versions[n] ?? i.versionId, servingLabel: i.servingLabel, quantity: i.quantity, key, ...(i.recipe ? { recipe: true } : {}) };
  });
  const { unsure } = deps;
  // The notes this call makes. They go again when every try was refused by the server; an earlier add's notes stay.
  let mine = (unsure?.ids ?? []).filter((id) => !unsure?.notes.has(id));
  const send: AddFoodDeps['add'] = async (to, item) => {
    for (const id of unsure?.ids ?? []) unsure?.notes.add(id); // before the call: from here on it may arrive, whatever the error says
    try {
      return await deps.add(to, item);
    } catch (e) {
      if (deps.isRefused?.(e)) for (const id of mine) unsure?.notes.delete(id);
      else mine = [];
      throw e;
    }
  };
  const mealId = await addFoodToDayWithRetry({ ...deps, add: send, edited }, target.meal, target.day, items, { isTransient: deps.isTransient, newId: deps.newKey, ...(deps.wait ? { wait: deps.wait } : {}) });
  // These foods are in: their keys go under every name they were kept by, with those names' notes, also from a first try in
  // another list. One left behind would make a later, real add of the same row add nothing.
  const sent = new Set(items.map((i) => i.key));
  const done = Object.keys(keys).filter((id) => sent.has(keys[id]));
  for (const id of done) delete keys[id];
  for (const note of [...(unsure?.notes ?? [])]) if (unsure?.ids.includes(note) || done.some((id) => id.startsWith(`${note}|`))) unsure?.notes.delete(note);
  deps.onAdded?.(items.map((i) => i.key ?? ''));
  return mealId;
}

export type AddOutcome = { kind: 'added'; mealId: string; keys: string[] } | { kind: 'no-signal' } | { kind: 'failed'; error: unknown };

/**
 * quickAddFoods with its answer as data. 'no-signal' = the caller may queue the meal by its numbers instead: there was no
 * signal and these foods were never sent, now or by an earlier tap, so they cannot be in the day too. An error's wording is
 * not proof of that ("the network connection was lost" can come after the server saved).
 */
export async function tryAddFoods(deps: QuickAddDeps & { unsure: UnsureAdd; isNoSignal: (e: unknown) => boolean }, target: FoodTarget, sources: readonly string[], list: readonly QuickItem[], keys: Record<string, string>): Promise<AddOutcome> {
  let sent: string[] = [];
  try {
    const mealId = await quickAddFoods({ ...deps, onAdded: (k) => (sent = k) }, target, sources, list, keys);
    return mealId === null ? { kind: 'failed', error: null } : { kind: 'added', mealId, keys: sent };
  } catch (error) {
    return deps.isNoSignal(error) && !isUnsure(deps.unsure) ? { kind: 'no-signal' } : { kind: 'failed', error };
  }
}

/**
 * The serving box's button for a meal: its foods, or its numbers when it has none or there is no signal (`queue` keeps them
 * on the phone). Returns true when the box can close. Never queues while an earlier add of the same meal is unsure.
 */
export async function addMealFromBox(
  deps: { isUnsure: () => boolean; addFoods: () => Promise<'added' | 'failed' | 'no-signal'>; queue: (n: MealNumbers) => Promise<boolean>; refuse: () => void },
  at: MealBoxAt,
  numbers: MealNumbers | null,
): Promise<boolean> {
  if (at.foods.length > 0) {
    const r = await deps.addFoods();
    return r === 'added' || (r === 'no-signal' && numbers !== null && (await deps.queue(numbers)));
  }
  if (!at.macros) return false;
  if (deps.isUnsure()) {
    deps.refuse();
    return false;
  }
  return deps.queue({ macros: at.macros, ...(at.label ? { label: at.label } : {}) });
}

/** The "Added" ticks of one meal and day (`at`), each with the add that made it: Undo clears only that one. */
export type Ticks = { at: string; rows: { key: string; add: string }[] };
export const withTick = (t: Ticks, at: string, key: string, add: string): Ticks => ({ at, rows: [...(t.at === at ? t.rows : []), { key, add }] });
export const hasTick = (t: Ticks, at: string, keys: readonly string[]): boolean => t.at === at && t.rows.some((r) => keys.includes(r.key));
export const withoutTick = (t: Ticks, add: string): Ticks => ({ ...t, rows: t.rows.filter((r) => r.add !== add) });

const REFRESH_WAIT_MS = 3000;
/**
 * After foods went in (or came out with Undo): the logged foods are read first, then the day. The other way round the lists
 * show the new meal before its foods are known: an untitled row whose + would log its calories without the foods. The day
 * does not wait for a read that fails or takes longer than 3 seconds.
 */
export async function refreshAfterAdd(deps: { foods: () => Promise<void>; day: () => void; wait?: (ms: number) => Promise<void> }): Promise<void> {
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  await Promise.race([deps.foods().catch(() => undefined), wait(REFRESH_WAIT_MS)]);
  deps.day();
}

/** Opens a past meal's list of foods; does nothing while an add is on its way, so the same foods are never sent from two places. */
export function openFoodList<T>(deps: { busy: boolean; close: () => void; open: (card: T) => void }, card: T | null): void {
  if (deps.busy) return;
  deps.close();
  if (card) deps.open(card);
}

/** Undo on the toast: the foods of that add, or the meals kept on the phone (and their "copied" marks). */
export function undoAdded<F, M extends { id: string }>(deps: { undoFoods: (f: F) => void; removeMeal: (m: M) => void; unmarkCopies: (ids: string[]) => void }, undo: { foods?: F; meals: readonly M[] }): void {
  if (undo.foods) deps.undoFoods(undo.foods);
  for (const m of undo.meals) deps.removeMeal(m);
  deps.unmarkCopies(undo.meals.map((m) => m.id));
}
