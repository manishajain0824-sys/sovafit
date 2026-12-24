// Add food › Recent: "Recent & frequent foods" (single foods, most used first, each at its usual amount) and
// "Meals you logged" (past meals by what is in them), plus the numbers of the logged-meal picker. Pure functions over the
// client's own logged items; the app only fetches the rows and draws them.

import { hiddenKey, laterOf, mealSignature } from './hidden-items';
import { addDays, diffDays, type IsoDate } from '../dates/dates';
import { servingDisplay } from '../nutrition/food-client';
import { shortDayLabel } from './food';
import type { MealSize, ServingCount } from './meal-once';
import { mealTypeOf, type MealType } from './meal-type';

/** One food the client logged in a meal, with the numbers it was logged at. */
export type LoggedItem = {
  id: string;
  /** The food version it was logged at: re-adding uses it, so the numbers shown are the numbers added. */
  versionId: string;
  mealId: string;
  position: number;
  /** The food's database id (the same for every version of it). */
  foodId: string;
  name: string;
  servingLabel: string;
  quantity: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  eatenOn: IsoDate;
  eatenAt: string;
  /** When it was logged (meal_items.created_at), whatever day it was logged to; missing = read as eatenAt. */
  loggedAt?: string;
  /** The meal's stored type (meals.meal_type); missing on an older row. */
  mealType?: string | null;
};

export type FoodAmount = { servingLabel: string; quantity: number };
export type CoreMacros = { kcal: number; protein: number; carbs: number; fat: number };

export type RecentFood = {
  foodId: string;
  /** The version last logged at the usual amount (+ adds this one, at `usual`). */
  versionId: string;
  name: string;
  /** Meals it was in, within the window. */
  count: number;
  lastAt: string;
  /** When it was last logged (not eaten): what a removed row comes back by. */
  lastLoggedAt: string;
  usual: FoodAmount;
  /** The numbers last logged at the usual amount. */
  macros: CoreMacros;
};

export type LoggedMealCard = {
  /** Its key in this list (the same foods at the same amounts): what Remove hides. */
  hideKey: string;
  mealId: string;
  /** Every meal in this row (its other sizes too), this one first. */
  mealIds: string[];
  slot: MealType;
  eatenOn: IsoDate;
  eatenAt: string;
  /** When these foods were last logged (not eaten), over every meal with the same foods. */
  lastLoggedAt: string;
  /** In the order they sit in the meal. */
  items: LoggedItem[];
  /** "Rolled oats, Banana, Semi-skimmed milk" (after 4: "+ 2 more"). */
  contents: string;
  kcal: number;
  /** How many servings of the first log it is (1 when that is not known). */
} & ServingCount;

/** The most foods one meal holds (add_meal_items refuses more). */
export const MEAL_ITEMS_MAX = 30;
const WINDOW_FOODS = 90;
const WINDOW_MEALS = 28;
const COLLATOR = new Intl.Collator('en', { sensitivity: 'base' });
const time = (iso: string) => Date.parse(iso);
const lastLogged = (items: readonly LoggedItem[]): string => items.reduce<string | null>((at, i) => laterOf(at, i.loggedAt ?? i.eatenAt), null) ?? '';
const amountKey = (a: FoodAmount) => `${a.servingLabel.trim().toLowerCase()}|${a.quantity}`;
const round2 = (x: number) => Math.round(x * 100) / 100;

/** The amount used most often; a tie goes to the most recent. Null with no uses. */
export function usualAmount(uses: readonly (FoodAmount & { eatenAt: string })[]): FoodAmount | null {
  const byKey = new Map<string, { count: number; last: FoodAmount & { eatenAt: string } }>();
  for (const u of uses) {
    const k = amountKey(u);
    const g = byKey.get(k);
    if (!g) byKey.set(k, { count: 1, last: u });
    else {
      g.count += 1;
      if (time(u.eatenAt) > time(g.last.eatenAt)) g.last = u;
    }
  }
  let best: { count: number; last: FoodAmount & { eatenAt: string } } | null = null;
  for (const g of byKey.values()) {
    if (!best || g.count > best.count || (g.count === best.count && time(g.last.eatenAt) > time(best.last.eatenAt))) best = g;
  }
  return best ? { servingLabel: best.last.servingLabel.trim(), quantity: best.last.quantity } : null;
}

/**
 * Single foods from the last 90 days (default up to 10): most meals first, then the most recently eaten, then A to Z. A
 * food logged twice in one meal counts once there. `hidden`: rows removed from the list (the next ones move up).
 */
export function recentFrequentFoods(items: readonly LoggedItem[], today: IsoDate, opts: { days?: number; limit?: number; hidden?: (foodId: string, lastLoggedAt: string) => boolean } = {}): RecentFood[] {
  const from = addDays(today, -((opts.days ?? WINDOW_FOODS) - 1));
  const byFood = new Map<string, { meals: Set<string>; uses: LoggedItem[]; last: LoggedItem; loggedAt: string }>();
  for (const i of items) {
    if (i.eatenOn < from) continue;
    const g = byFood.get(i.foodId);
    if (!g) {
      byFood.set(i.foodId, { meals: new Set([i.mealId]), uses: [i], last: i, loggedAt: lastLogged([i]) });
      continue;
    }
    g.loggedAt = laterOf(g.loggedAt, lastLogged([i])) ?? g.loggedAt;
    if (time(i.eatenAt) > time(g.last.eatenAt)) g.last = i;
    if (g.meals.has(i.mealId)) continue;
    g.meals.add(i.mealId);
    g.uses.push(i);
  }
  const out: RecentFood[] = [];
  for (const [foodId, g] of byFood) {
    if (opts.hidden?.(foodId, g.loggedAt)) continue;
    const usual = usualAmount(g.uses) ?? { servingLabel: g.last.servingLabel, quantity: g.last.quantity };
    const at = g.uses.filter((u) => amountKey(u) === amountKey(usual)).sort((a, b) => time(b.eatenAt) - time(a.eatenAt))[0] ?? g.last;
    out.push({ foodId, versionId: at.versionId, name: g.last.name, count: g.meals.size, lastAt: g.last.eatenAt, lastLoggedAt: g.loggedAt, usual, macros: { kcal: at.kcal, protein: at.protein, carbs: at.carbs, fat: at.fat } });
  }
  return out
    .sort((a, b) => b.count - a.count || time(b.lastAt) - time(a.lastAt) || COLLATOR.compare(a.name, b.name))
    .slice(0, opts.limit ?? 10);
}

/** The count alone; 1 when it is not known. */
export const servingCount = (c: ServingCount | undefined): ServingCount => ({ servings: c?.servings ?? 1, ...(c?.exact === undefined ? {} : { exact: c.exact }) });

/** "A, B ×2, C, D + 2 more": the same food twice shows once with ×2. */
export function contentsLine(all: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const n of all) counts.set(n, (counts.get(n) ?? 0) + 1);
  const names = [...counts].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n));
  const shown = names.slice(0, 4).join(', ');
  return names.length > 4 ? `${shown} + ${names.length - 4} more` : shown;
}

/**
 * Past meals with two foods or more from the last 28 days (default up to 5), newest first. The same foods at the same
 * amounts show once (the newest); with `sizes` (mealSizes) the same meal at another size does too, and a row removed at
 * any size is gone until it is logged again. Single-food meals are left out: that food is in the foods list.
 */
export function mealsYouLogged(items: readonly LoggedItem[], today: IsoDate, opts: { days?: number; limit?: number; timeZone?: string; hidden?: (key: string, lastLoggedAt: string) => boolean; sizes?: ReadonlyMap<string, MealSize> } = {}): LoggedMealCard[] {
  const from = addDays(today, -((opts.days ?? WINDOW_MEALS) - 1));
  const byMeal = new Map<string, LoggedItem[]>();
  for (const i of items) {
    if (i.eatenOn < from) continue;
    const list = byMeal.get(i.mealId);
    if (list) list.push(i);
    else byMeal.set(i.mealId, [i]);
  }
  const meals = [...byMeal.values()]
    .filter((list) => list.length >= 2)
    .map((list) => [...list].sort((a, b) => a.position - b.position))
    .sort((a, b) => time(b[0]!.eatenAt) - time(a[0]!.eatenAt));
  // The newest meal by day is the one shown, but the same foods may have been logged later to an earlier day.
  const rowOf = (list: readonly LoggedItem[]) => opts.sizes?.get(list[0]!.mealId)?.row ?? mealSignature(list);
  const rows = new Map<string, { loggedAt: string; hideKeys: Set<string>; mealIds: string[] }>();
  for (const list of meals) {
    const r = rows.get(rowOf(list)) ?? { loggedAt: '', hideKeys: new Set<string>(), mealIds: [] };
    r.loggedAt = laterOf(r.loggedAt, lastLogged(list)) ?? '';
    r.mealIds.push(list[0]!.mealId);
    r.hideKeys.add(hiddenKey(mealSignature(list)));
    rows.set(rowOf(list), r);
  }
  const seen = new Set<string>();
  const out: LoggedMealCard[] = [];
  for (const list of meals) {
    if (out.length >= (opts.limit ?? 5)) break;
    const row = rowOf(list);
    if (seen.has(row)) continue;
    seen.add(row);
    const first = list[0]!;
    const hideKey = hiddenKey(mealSignature(list));
    const { loggedAt, hideKeys, mealIds } = rows.get(row)!;
    const lastLoggedAt = loggedAt || first.eatenAt;
    if ([...hideKeys].some((k) => opts.hidden?.(k, lastLoggedAt))) continue;
    out.push({
      hideKey,
      mealId: first.mealId,
      mealIds,
      slot: mealTypeOf(first, opts.timeZone),
      eatenOn: first.eatenOn,
      eatenAt: first.eatenAt,
      lastLoggedAt,
      items: list,
      contents: contentsLine(list.map((i) => i.name.trim())),
      kcal: Math.round(list.reduce((s, i) => s + i.kcal, 0)),
      ...servingCount(opts.sizes?.get(first.mealId)),
    });
  }
  return out;
}

/** "today", "yesterday", "last Wed" within a week, else the short date. */
export function recentDayLabel(day: IsoDate, today: IsoDate): string {
  const back = diffDays(day, today);
  const label = shortDayLabel(day, today);
  return back <= 0 ? 'today' : back === 1 ? 'yesterday' : back < 7 ? `last ${label.slice(0, 3)}` : label;
}

const WEIGHT_UNITS = new Set(['g', 'ml', 'oz']);
const qtyText = (q: number) => String(round2(q));

/** "40 g", "80 ml", "1 medium", "1.5 × 100 g". */
export function amountLabel(a: FoodAmount): string {
  const unit = servingDisplay(a.servingLabel).trim();
  if (WEIGHT_UNITS.has(unit.toLowerCase())) return `${qtyText(a.quantity)} ${unit}`;
  if (/^\d/.test(unit)) return `${qtyText(a.quantity)} × ${unit}`;
  return `${qtyText(a.quantity)} ${unit}`;
}

/** The logged numbers of an item scaled to a new amount of the same serving. */
export function scaleLoggedItem(item: Pick<LoggedItem, 'quantity' | 'kcal' | 'protein' | 'carbs' | 'fat'>, quantity: number): CoreMacros {
  const f = item.quantity > 0 && quantity > 0 ? quantity / item.quantity : 0;
  return { kcal: round2(item.kcal * f), protein: round2(item.protein * f), carbs: round2(item.carbs * f), fat: round2(item.fat * f) };
}

/** The picker's live total: ticked foods with a usable amount (null = not a number). */
export function pickedTotal(rows: readonly { item: LoggedItem; on: boolean; quantity: number | null }[]): CoreMacros & { count: number } {
  const t = { count: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const r of rows) {
    if (!r.on || r.quantity === null || !(r.quantity > 0)) continue;
    const m = scaleLoggedItem(r.item, r.quantity);
    t.count += 1;
    t.kcal += m.kcal;
    t.protein += m.protein;
    t.carbs += m.carbs;
    t.fat += m.fat;
  }
  return { count: t.count, kcal: round2(t.kcal), protein: round2(t.protein), carbs: round2(t.carbs), fat: round2(t.fat) };
}
