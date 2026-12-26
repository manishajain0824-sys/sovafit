import { amountLabel, compactMacroLine, hiddenIn, laterOf, recentFrequentFoods, type HiddenItem, type IsoDate, type LoggableFood, type LoggedItem, type RecentFood, type ServingOption } from '@caltracker/shared';
import type { ListedFood, NewItem } from './food-items-api';
import { favoriteMeta, myFoodQuickAdd, recentQuickAdd, withPacketServing } from './food-search-flow';
import { lastLoggedByFood } from './log-meal-logic';

/** A Recent food's line, on the main page and on Search foods: the usual amount, then the numbers logged at it. */
export const recentFoodMeta = (f: RecentFood): string =>
  [amountLabel(f.usual), compactMacroLine({ calories: f.macros.kcal, protein: f.macros.protein, carbs: f.macros.carbs, fat: f.macros.fat })].filter(Boolean).join(' · ');

/** One food row of Search foods. */
export type PickerRow<F extends LoggableFood = LoggableFood> = {
  id: string;
  /** The food as listed (what the search leaves out when it is already shown). */
  food: F;
  /** What the + and the heart start at; null when the food has no serving (no +). */
  add: NewItem | null;
  /** The food opened at that amount; null when it has to be read first (it was logged at an older version). */
  atAmount: LoggableFood | null;
  /** The amount and its numbers, as the main page's matching list shows them; null when not known. */
  amount: string | null;
  /** When it was last logged, scanned or made: what a removed row is compared with. */
  at: string | null;
};

const startAt = (food: LoggableFood, add: NewItem): LoggableFood => ({ ...food, last: { servingLabel: add.servingLabel, quantity: add.quantity } });

/**
 * The three lists of Search foods, each at the amount the main page's matching list shows. A favorite is listed once, in
 * Favorites (not again in Recent). Removed rows are left out of Recent and My foods, by the same markers as the main page.
 * While a name is typed nothing is left out: searching is how a removed food is found again.
 */
export function pickerLists(d: {
  mine: readonly (LoggableFood & { addedAt: string })[];
  recent: readonly ListedFood[];
  favs: readonly ListedFood[];
  isFav: (foodId: string) => boolean;
  marks: readonly HiddenItem[];
  /** What was logged in the last 90 days: the usual amounts, and when each food was last logged. */
  logged: readonly LoggedItem[];
  today: IsoDate;
  /** When each food was last scanned, by food id. */
  scannedAt: ReadonlyMap<string, string>;
  packets: Readonly<Record<string, ServingOption>>;
  /** The typed name, or '' when the lists are browsed. */
  term: string;
}): { favs: PickerRow<ListedFood>[]; recent: PickerRow<ListedFood>[]; mine: PickerRow[] } {
  const term = d.term.toLowerCase();
  const matches = (r: { food: LoggableFood }) => r.food.snapshot.name.toLowerCase().includes(term);
  const loggedAt = lastLoggedByFood(d.logged);
  const usual = new Map(recentFrequentFoods(d.logged, d.today, { limit: Infinity }).map((f) => [f.foodId, f]));
  const inList = (kind: 'recent_food' | 'saved_food') => {
    const hidden = hiddenIn(d.marks, kind);
    return (r: { id: string; at: string | null }) => term !== '' || !hidden(r.id, r.at);
  };
  const row = <F extends LoggableFood>(r: { id: string; at: string | null; food: F }, start: (f: LoggableFood) => NewItem | null): PickerRow<F> => {
    const food = withPacketServing(r.food, r.id, d.packets);
    const add = start(food);
    const atAmount = add ? startAt(food, add) : null;
    return { ...r, add, atAmount, amount: atAmount ? favoriteMeta(atAmount) : null };
  };
  const recentRow = (r: { id: string; at: string | null; food: ListedFood }): PickerRow<ListedFood> => {
    const u = usual.get(r.id);
    // Not logged in the last 90 days: no usual amount, so the last one.
    if (!u) return row(r, (f) => recentQuickAdd(f, ''));
    const add: NewItem = { versionId: u.versionId, servingLabel: u.usual.servingLabel, quantity: u.usual.quantity, key: '' };
    return { ...r, add, atAmount: u.versionId === r.food.versionId ? startAt(withPacketServing(r.food, r.id, d.packets), add) : null, amount: recentFoodMeta(u) };
  };
  const pinned = new Set(d.favs.filter((f) => d.isFav(f.dbFoodId)).map((f) => f.dbFoodId));
  return {
    favs: d.favs
      .filter((f) => pinned.has(f.dbFoodId))
      .map((f) => ({ id: f.dbFoodId, at: null, food: f }))
      .filter(matches)
      .map((r) => row(r, (f) => recentQuickAdd(f, ''))),
    recent: d.recent
      .filter((f) => !pinned.has(f.dbFoodId))
      .map((f) => ({ id: f.dbFoodId, at: loggedAt.get(f.dbFoodId) ?? null, food: f }))
      .filter((r) => matches(r) && inList('recent_food')(r))
      .map(recentRow),
    mine: d.mine
      .map((f) => {
        const id = f.foodId ?? f.versionId;
        return { id, at: laterOf(laterOf(f.addedAt, d.scannedAt.get(id)), loggedAt.get(id)), food: f };
      })
      .filter((r) => matches(r) && inList('saved_food')(r))
      .map((r) => row(r, (f) => myFoodQuickAdd(f, d.favs, ''))),
  };
}

/** The grey line under a name: who it is from, then the amount. A number and its unit stay on one line. */
/** The macros "2.4 P · 54.3 C · 0.7 F" stay one unit: a line too long breaks before them, never inside them. */
export const rowMeta = (...parts: (string | null | undefined)[]): string =>
  parts
    .filter(Boolean)
    .join(' · ')
    .replace(/(\d) (kcal|g|P|C|F)\b/g, '$1\u00A0$2')
    .replace(/(?:\d[\d,.]*\u00A0[PCF] · )+\d[\d,.]*\u00A0[PCF]\b/g, (m) => m.replace(/ · /g, '\u00A0·\u00A0'));
