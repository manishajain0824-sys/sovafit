// Shopping list (nutrition screen 6; plan docs/superpowers/plans/2026-12-20-shopping-list.md).
// The plan list is worked out on the phone from the week's meal plan and never stored; only ticks and the client's own
// items are (shopping_lists / shopping_list_items, client-only). Everything here is pure.
import { addDays, isoWeekday, startOfWeek, type IsoDate } from '../dates/dates';
import { MONTHS_SHORT } from '../dates/format';
import { smartFilter } from '../search/smart-search';
import { foodNorm } from './food-norm';
import { formatMeasureQty } from './household-units';

/** The database limits (migrations 20261221000000_shopping_lists.sql and 20261230200000_shopping_list_recipes.sql). */
export const SHOPPING_LIMITS = { listName: 40, itemName: 80, amount: 20, planKey: 140, items: 200, lists: 20, recipes: 50, minServings: 0.5, maxServings: 100 } as const;

/** The fixed "Common items" chips of the Add items sheet (no purchase history). */
export const COMMON_SHOPPING_ITEMS = ['Bananas', 'Milk', 'Eggs', 'Bread', 'Onions', 'Tomatoes', 'Spinach', 'Rice', 'Coffee'] as const;
/** At most this many "From your recipes" chips (alphabetical). */
const RECIPE_CHIPS = 12;

export type ShoppingUnit = 'g' | 'ml' | 'count' | 'none';

/** One counted meal of a day, as the phone resolved it (the coach's day change, then a swap or pick, then the plan). */
export type ShoppingMeal =
  /** `servingLabel` tells a liquid from a weighed food (see shoppingIsLiquid). */
  | { kind: 'food'; name: string; grams: number | null; servingLabel?: string | null }
  /** A planned recipe (`grams` of it) or a recipe-book pick (`servings` of it). `entryRecipeId`: the client put it on the list. */
  | { kind: 'recipe'; name: string; versionId: string | null; grams?: number | null; servings?: number | null; entryRecipeId?: string }
  | { kind: 'coach_meal'; name: string; coachMealId: string | null }
  /** Quick entries and picks with nothing chosen: nothing to buy. */
  | { kind: 'skip' };

/** `servingLabel`: the recipe ingredient's serving ("1 cup", "100 ml", "g"), which tells a liquid from a weighed food. */
export type ShoppingIngredient = { name: string; grams: number; servingLabel?: string | null };
/**
 * A recipe version the client can read, with its recipe's CURRENT ingredients. `totalGrams`, `yieldServings` and
 * `plannedKcal` (kcal per serving) are the planned version's; `currentYieldServings` and `currentKcal` are those of the
 * recipe's current version. Left out, the current ones equal the planned ones (a recipe never edited).
 */
export type ShoppingRecipe = {
  totalGrams: number;
  yieldServings: number;
  plannedKcal?: number;
  currentYieldServings?: number;
  currentKcal?: number;
  ingredients: readonly ShoppingIngredient[];
};

/**
 * What a planned serving is divided by to scale the current ingredients. Yield unchanged: that yield. Yield changed: the
 * coach either divided the same batch differently ("makes 2" corrected to "makes 4": whole-batch calories about equal,
 * so the planned yield) or scaled the batch (calories follow the yield: the current yield). Decided in logs: the batch
 * calorie ratio r against the yield ratio y. No calories on either side, or no current version: the current yield.
 */
export function shoppingServingsDivisor(r: ShoppingRecipe): number {
  const planned = r.yieldServings;
  const current = r.currentYieldServings ?? planned;
  if (current === planned) return planned;
  const pk = (r.plannedKcal ?? 0) * planned;
  const ck = (r.currentKcal ?? 0) * current;
  if (!(pk > 0) || !(ck > 0)) return current;
  const lr = Math.log(ck / pk);
  return Math.abs(lr) < Math.abs(lr - Math.log(current / planned)) ? planned : current;
}

/** Servings of the planned version for one planned meal: planned grams ÷ its weight per serving, or the picked servings. */
export function shoppingRecipeServings(m: { grams?: number | null; servings?: number | null }, r: ShoppingRecipe): number {
  if (m.grams != null && m.grams > 0) return m.grams / (r.totalGrams / r.yieldServings);
  return m.servings ?? 1;
}

/** A recipe the client put on the list, as it feeds a line. */
export type AddedRecipe = { recipeId: string; name: string; servings: number };
/** One ingredient of one meal on one day. `occ` names that meal (day:index), so a meal counts once per line. */
export type ShoppingRawLine = { name: string; unit: ShoppingUnit; qty: number | null; meal: string; occ: string; unavailable: boolean; added?: AddedRecipe };
/**
 * Raw lines with the same food and unit, summed. `mealCount` counts plan meals; `added` (only when there are some) the
 * recipes the client put on the list, so the line's sheet can remove each.
 */
export type ShoppingLine = { key: string; name: string; unit: ShoppingUnit; qty: number | null; meals: string[]; mealCount: number; unavailable: boolean; added?: AddedRecipe[] };

const LIQUID_WORDS = new Set(['oil', 'milk', 'juice', 'water', 'stock', 'broth', 'vinegar', 'drink', 'wine', 'kefir', 'buttermilk', 'lassi', 'syrup', 'smoothie']);

/**
 * Whether an ingredient is bought by volume (shown in ml). The serving label decides first: a weight ("100 g", "oz") is
 * not, a volume ("250 ml", "1 l") is. Otherwise the name's main word (before a comma, the last word) does: "Olive oil",
 * "Orange juice", "Soy sauce" are liquids; "Milk powder", "Tuna in oil" are not. Plan data is grams only; 1 ml is counted
 * as 1 g, as for foods logged in ml.
 */
export function shoppingIsLiquid(name: string, servingLabel: string | null | undefined): boolean {
  const unit = (servingLabel ?? '').trim().toLowerCase().replace(/^[\d.,\s×x]+/, '');
  if (/^(g|gram|grams|kg|oz|lb|lbs)$/.test(unit)) return false;
  if (/^(ml|l|litre|litres|liter|liters|cl|dl)$/.test(unit)) return true;
  // Cap first and match only a bracket with no bracket inside: `[^)]*` rescans to the end from every "(" without a ")"
  // (quadratic on a long run of them); `[^()]*` stops at the next "(", so the match is linear.
  const head = name.slice(0, 200).toLowerCase().split(',')[0]!.replace(/\([^()]*\)/g, ' ').trim();
  if (/\s(in|with)\s/.test(` ${head} `)) return false;
  const words = head.split(/[\s-]+/).filter(Boolean);
  const last = words[words.length - 1] ?? '';
  return LIQUID_WORDS.has(last) || (last === 'sauce' && words[words.length - 2] === 'soy');
}

const cap = (name: string): string => name.trim().replace(/\s+/g, ' ').slice(0, SHOPPING_LIMITS.itemName).trim();

/**
 * The week's meals as raw lines: a food is one line of its grams; a recipe is its ingredients scaled to the amount
 * planned (servings ÷ `shoppingServingsDivisor`; planned grams become servings by the planned version's weight per serving); a coach meal is its ingredient lines as the coach wrote them.
 * A recipe or coach meal the client cannot read becomes one line with its own name.
 * `recipes` by recipe version id, `coachMeals` (ingredients text) by coach meal id.
 */
export function planShoppingLines(
  days: readonly (readonly ShoppingMeal[])[],
  recipes: Readonly<Record<string, ShoppingRecipe>>,
  coachMeals: Readonly<Record<string, string>>,
): ShoppingRawLine[] {
  const out: ShoppingRawLine[] = [];
  days.forEach((meals, d) =>
    meals.forEach((m, i) => {
      if (m.kind === 'skip') return;
      const occ = `${d}:${i}`;
      const meal = cap(m.name);
      const added = m.kind === 'recipe' && m.entryRecipeId ? { added: { recipeId: m.entryRecipeId, name: meal, servings: m.servings ?? 1 } } : {};
      const whole = (unavailable: boolean) => out.push({ name: meal, unit: 'none', qty: null, meal, occ, unavailable, ...added });
      if (m.kind === 'food') {
        const unit = shoppingIsLiquid(m.name, m.servingLabel) ? 'ml' : 'g';
        out.push(m.grams && m.grams > 0 ? { name: meal, unit, qty: m.grams, meal, occ, unavailable: false } : { name: meal, unit: 'none', qty: null, meal, occ, unavailable: false });
        return;
      }
      if (m.kind === 'coach_meal') {
        const text = m.coachMealId ? coachMeals[m.coachMealId] : undefined;
        const names = (text ?? '').split('\n').map((l) => cap(l.replace(/^\s*[-•*·]+\s*/, ''))).filter(Boolean);
        if (names.length === 0) whole(false);
        else for (const name of names) out.push({ name, unit: 'none', qty: null, meal, occ, unavailable: false });
        return;
      }
      const r = m.versionId ? recipes[m.versionId] : undefined;
      if (!r || r.ingredients.length === 0) return whole(true);
      const scale = shoppingRecipeServings(m, r) / shoppingServingsDivisor(r);
      for (const ing of r.ingredients) out.push({ name: cap(ing.name), unit: shoppingIsLiquid(ing.name, ing.servingLabel) ? 'ml' : 'g', qty: ing.grams * scale, meal, occ, unavailable: false, ...added });
    }),
  );
  return out;
}

/** The stable key a tick is saved under (`plan_key`): unit + normalised name. */
export function shoppingLineKey(name: string, unit: ShoppingUnit): string {
  return `${unit}:${foodNorm(name) || name.trim().toLowerCase()}`.slice(0, SHOPPING_LIMITS.planKey);
}

/** Sums lines with the same food and unit; keeps the meals they come from and how many meals. Sorted by name. */
export function mergeShoppingLines(lines: readonly ShoppingRawLine[]): ShoppingLine[] {
  const byKey = new Map<string, Omit<ShoppingLine, 'added' | 'mealCount'> & { occs: Set<string>; added: Map<string, AddedRecipe> }>();
  for (const l of lines) {
    const key = shoppingLineKey(l.name, l.unit);
    let m = byKey.get(key);
    if (!m) {
      m = { key, name: l.name, unit: l.unit, qty: null, meals: [], unavailable: false, occs: new Set(), added: new Map() };
      byKey.set(key, m);
    }
    if (l.qty != null) m.qty = (m.qty ?? 0) + l.qty;
    if (!m.meals.includes(l.meal)) m.meals.push(l.meal);
    if (l.added) m.added.set(l.occ, l.added);
    else m.occs.add(l.occ);
    m.unavailable ||= l.unavailable;
  }
  return [...byKey.values()]
    .map(({ occs, added, ...m }): ShoppingLine => ({ ...m, mealCount: occs.size, ...(added.size ? { added: [...added.values()] } : {}) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

const ceilTo = (n: number, step: number): number => Math.ceil(n / step - 1e-9) * step;

/** "540 g", "1.4 kg", "60 ml", "1.5 l", "6". Weights round up (better a little extra than short). Empty when there is no amount. */
export function formatShoppingAmount(qty: number | null, unit: ShoppingUnit): string {
  if (qty == null || !Number.isFinite(qty) || qty <= 0 || unit === 'none') return '';
  if (unit === 'count') return formatMeasureQty(qty);
  const [small, big] = unit === 'g' ? ['g', 'kg'] : ['ml', 'l'];
  if (qty >= 1000) return `${Number((ceilTo(qty, 100) / 1000).toFixed(1))} ${big}`;
  return `${qty >= 50 ? ceilTo(qty, 10) : Math.ceil(qty - 1e-9)} ${small}`;
}

/**
 * Where a line comes from (two names at most): "Salmon tray bake, rice bowl · 5 meals" from the plan, "Breakfast
 * Sandwich · 6 servings" for an added recipe, "Breakfast Sandwich · 2 meals in your plan + 6 servings added" for both.
 */
export function shoppingFromText(l: Pick<ShoppingLine, 'meals' | 'mealCount' | 'unavailable' | 'added'>): string {
  if (l.unavailable) return 'Ingredients not available';
  const names = l.meals.slice(0, 2).join(', ') + (l.meals.length > 2 ? ` +${l.meals.length - 2} more` : '');
  const servings = (l.added ?? []).reduce((sum, a) => sum + a.servings, 0);
  const meals = l.mealCount > 0 ? `${l.mealCount} ${l.mealCount === 1 ? 'meal' : 'meals'}` : '';
  const added = servings > 0 ? `${formatMeasureQty(servings)} ${servings <= 1 ? 'serving' : 'servings'}` : '';
  // With both, say which is which: meals are the plan's, servings are what the client added.
  const both = meals && added ? `${meals} in your plan + ${added} added` : meals || added;
  return `${names} · ${both}`;
}

/** The week the list is for (its Monday): this week, or next week from Friday on. */
export function shoppingWeek(today: IsoDate): IsoDate {
  const monday = startOfWeek(today);
  return isoWeekday(today) >= 5 ? addDays(monday, 7) : monday;
}

/** "Mon 21 to Sun 27 Dec", or "Mon 28 Dec to Sun 3 Jan" across months. */
export function shoppingWeekLabel(monday: IsoDate): string {
  const sunday = addDays(monday, 6);
  const mon = (d: IsoDate) => MONTHS_SHORT[Number(d.slice(5, 7)) - 1];
  const day = (d: IsoDate) => Number(d.slice(8, 10));
  return mon(monday) === mon(sunday) ? `Mon ${day(monday)} to Sun ${day(sunday)} ${mon(sunday)}` : `Mon ${day(monday)} ${mon(monday)} to Sun ${day(sunday)} ${mon(sunday)}`;
}

/** "15 items · 10 still to buy". */
export function shoppingSummary(total: number, toBuy: number): string {
  if (total === 0) return 'No items yet';
  return `${total} ${total === 1 ? 'item' : 'items'} · ${toBuy === 0 ? 'all bought' : `${toBuy} still to buy`}`;
}

export type ShoppingTextRow = { name: string; amount: string; checked: boolean };

/** Plain text for the phone's share sheet: to-buy first, then already have. */
export function shoppingListText(title: string, week: string | null, rows: readonly ShoppingTextRow[]): string {
  const line = (r: ShoppingTextRow) => `- ${r.name}${r.amount ? `, ${r.amount}` : ''}`;
  const toBuy = rows.filter((r) => !r.checked);
  const have = rows.filter((r) => r.checked);
  const parts = [`Shopping list: ${title}${week ? `\nFor ${week}` : ''}`];
  if (toBuy.length) parts.push(['To buy', ...toBuy.map(line)].join('\n'));
  if (have.length) parts.push(['Already have', ...have.map(line)].join('\n'));
  return parts.join('\n\n');
}

export type AddItemChip = { name: string; key: string; added: boolean };
export type AddItemsSuggestions = { common: AddItemChip[]; recipes: AddItemChip[]; typed: AddItemChip | null };

/**
 * The Add items sheet: typed names the client picked, then the common items, and the ingredient names of their recipes
 * (not repeating a common item), filtered by the query. A query matching no chip becomes its own chip. Names already on
 * the list are marked `added` (mockup v19: greyed with a tick, a tap does nothing).
 */
export function addItemsSuggestions(query: string, recipeNames: readonly string[], onList: readonly string[], extra: readonly string[] = []): AddItemsSuggestions {
  const listed = new Set(onList.map((n) => foodNorm(n)));
  const seen = new Set<string>();
  const chip = (name: string): AddItemChip | null => {
    const n = foodNorm(name);
    if (!n || seen.has(n)) return null;
    seen.add(n);
    return { name, key: shoppingLineKey(name, 'none'), added: listed.has(n) };
  };
  const common = [...extra.map(cap), ...COMMON_SHOPPING_ITEMS].flatMap((n) => chip(n) ?? []);
  const fromRecipes = [...recipeNames]
    .map(cap)
    .sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
    .flatMap((n) => chip(n) ?? [])
    .slice(0, RECIPE_CHIPS);
  const q = cap(query);
  if (!q) return { common, recipes: fromRecipes, typed: null };
  const typed = seen.has(foodNorm(q)) || !foodNorm(q) ? null : { name: q, key: shoppingLineKey(q, 'none'), added: listed.has(foodNorm(q)) };
  return { common: smartFilter(common, q, (c) => c.name), recipes: smartFilter(fromRecipes, q, (c) => c.name), typed };
}

export type NewOwnItem = { list_id: string; source: 'own'; name: string };

/** The rows for one insert: names trimmed, blanks and duplicates (also against the list) dropped, capped at the room left. */
export function newOwnItems(picked: readonly string[], onList: readonly string[], listId: string, onListCount: number): NewOwnItem[] {
  const seen = new Set(onList.map((n) => foodNorm(n)));
  const room = Math.max(0, SHOPPING_LIMITS.items - onListCount);
  const out: NewOwnItem[] = [];
  for (const raw of picked) {
    const name = cap(raw);
    const n = foodNorm(name);
    if (!name || !n || seen.has(n)) continue;
    seen.add(n);
    out.push({ list_id: listId, source: 'own', name });
  }
  return out.slice(0, room);
}

/** Null when a list name is fine (1-40 characters once trimmed). */
export function listNameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return 'Give the list a name.';
  if (n.length > SHOPPING_LIMITS.listName) return `Keep the name to ${SHOPPING_LIMITS.listName} characters.`;
  return null;
}
