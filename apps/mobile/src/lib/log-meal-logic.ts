import { addDays, contentsLine, hiddenKey, laterOf, normalizeSearchText, searchMeals, servingCount, mealTypeOf, type DefaultMeal, type IsoDate, type LoggedItem, type MealSearchItem, type MealSize, type ServingCount } from '@caltracker/shared';
import { searchRecipes, type RecipeItem } from './recipes-logic';

/** Log meal (Log meal and recipe page mockups, A): four tabs, Search is the one that opens first. */
export type LogTab = 'assigned' | 'favorites' | 'search' | 'manual' | 'saved';
/**
 * The chips under the search box: Recent (the search list), Favorites, Assigned and Saved. Manual (type the calories) is
 * no chip any more: the Create menu opens it, and no chip is on while it is shown.
 */
export const LOG_CHIPS: readonly { key: Exclude<LogTab, 'manual'>; label: string }[] = [
  { key: 'search', label: 'Recent' },
  { key: 'favorites', label: 'Favorites' },
  { key: 'assigned', label: 'Assigned' },
  { key: 'saved', label: 'Saved' },
];

/** The Create menu: what each entry opens. Custom food and New meal open their screens; Type calories shows the Manual form. */
export type CreateEntry = 'custom_food' | 'new_meal' | 'type_calories';
export const CREATE_ENTRIES: readonly { key: CreateEntry; label: string; hint: string }[] = [
  { key: 'custom_food', label: 'Custom food', hint: 'Add a food with its own nutrition' },
  { key: 'new_meal', label: 'New meal', hint: 'Build a meal from foods, a photo or numbers' },
  { key: 'type_calories', label: 'Type calories', hint: 'Log a name and calories without searching' },
];

/** One day button in the When sheet: "Today / Sat 19", "Yesterday / Fri 18", "Thu / 17". */
export type SheetDay = { day: IsoDate; top: string; sub: string };

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const weekdayOf = (day: IsoDate): string => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()] ?? '';
const dateNumber = (day: IsoDate): string => String(Number(day.slice(8, 10)));

/**
 * The day row of the When sheet: today, yesterday and the two days before them; the calendar button shows the rest of
 * the week (`pickerDays`). A day outside the four (picked from the calendar) takes the fourth button, so the choice
 * stays visible when the sheet is opened again.
 */
export function sheetDays(today: IsoDate, chosen: IsoDate = today): SheetDay[] {
  const four = Array.from({ length: 4 }, (_, i) => addDays(today, -i));
  const days = four.includes(chosen) || chosen > today ? four : [...four.slice(0, 3), chosen];
  return days.map((day) => {
    const ago = day === today ? 0 : day === addDays(today, -1) ? 1 : 2;
    return {
      day,
      top: ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : weekdayOf(day),
      sub: ago < 2 ? `${weekdayOf(day)} ${dateNumber(day)}` : dateNumber(day),
    };
  });
}

/** Saved holds what the client logged by hand ("Logged meals") and their recipes. */
export type SavedKind = 'meals' | 'recipes' | 'foods';
export const SAVED_KINDS: readonly { key: SavedKind; label: string }[] = [
  { key: 'meals', label: 'Logged meals' },
  { key: 'recipes', label: 'Recipes' },
  { key: 'foods', label: 'Foods' },
];

/** The most rows Saved shows. */
export const SAVED_LIMIT = 50;

/** What the coach assigned: the coach's meals, in the order they were given. */
export const assignedMeals = (items: readonly MealSearchItem[]): MealSearchItem[] => items.filter((i) => i.source === 'coach');

/** A row of Logged meals: the last log of a meal, how many servings of the first log it is, and the keys of all its sizes. */
export type OnceMeal = MealSearchItem & ServingCount & { keys: readonly string[] };

/**
 * Each meal once (MJ, 24 Dec): the same foods in the same proportions are one row, the last one logged. Two typed names
 * for the same foods stay two rows; a log without a name joins the named row when there is only one. A meal whose
 * calories were typed has no foods to compare and keeps its row.
 */
export function mealsOnce(own: readonly MealSearchItem[], sizes: ReadonlyMap<string, MealSize>): OnceMeal[] {
  const newest = [...own].sort((a, b) => (b.lastEatenAt ?? '').localeCompare(a.lastEatenAt ?? '') || a.name.localeCompare(b.name));
  const sizeOf = (m: MealSearchItem) => (m.lastMealId ? sizes.get(m.lastMealId) : undefined);
  const names = new Map<string, Map<string, string>>();
  for (const m of newest) {
    const row = sizeOf(m)?.row;
    if (row === undefined) continue;
    const known = names.get(row) ?? names.set(row, new Map()).get(row)!;
    const name = m.unnamed ? '' : normalizeSearchText(m.name);
    if (name && !known.has(name)) known.set(name, m.name);
  }
  const rows = new Map<string, OnceMeal>();
  for (const m of newest) {
    const size = sizeOf(m);
    const known = size ? [...names.get(size.row)!] : [];
    const only = m.unnamed && known.length === 1 ? known[0] : undefined;
    const id = size ? `${size.row}|${only ? only[0] : m.unnamed ? '' : normalizeSearchText(m.name)}` : m.key;
    const g = rows.get(id);
    if (!g) {
      rows.set(id, { ...m, ...(only ? { name: only[1], unnamed: false } : {}), ...servingCount(size), keys: [m.key] });
      continue;
    }
    g.keys = [...g.keys, m.key];
    g.count += m.count;
    g.lastLoggedAt = laterOf(g.lastLoggedAt ?? g.lastEatenAt, m.lastLoggedAt ?? m.lastEatenAt);
    g.thumbPath ??= m.thumbPath;
  }
  return [...rows.values()];
}

/**
 * The client's own logged meals, newest first, each once, optionally narrowed by a typed name. `hidden`: rows removed from
 * this list; a meal removed at one size is gone at every size until it is logged again.
 */
export function loggedMeals(items: readonly MealSearchItem[], query: string, hidden: (key: string, at: string | null) => boolean = () => false, sizes: ReadonlyMap<string, MealSize> = new Map(), limit = SAVED_LIMIT): OnceMeal[] {
  const own = mealsOnce(items.filter((i) => i.source === 'own'), sizes).filter((m) => !m.keys.some((k) => hidden(hiddenKey(k), m.lastLoggedAt ?? m.lastEatenAt)));
  if (query.trim() !== '') return searchMeals(own, query, limit);
  return own.slice(0, limit);
}

/** Recipes the client can see (shared by the coach, or their own), narrowed by a typed name. */
export const savedRecipes = (recipes: readonly RecipeItem[], query: string): RecipeItem[] => searchRecipes(recipes, query).slice(0, SAVED_LIMIT);

/** The small meal word above a saved row ("Lunch"), from when it was last eaten. Null when never. */
export function mealSlot(item: MealSearchItem): DefaultMeal | null {
  if (!item.lastEatenAt) return null;
  const d = new Date(item.lastEatenAt);
  // The same rule as the Food log's own labels: the type saved with the meal, else the time (Breakfast until 11:00).
  return Number.isNaN(d.getTime()) ? null : mealTypeOf({ eatenAt: item.lastEatenAt, mealType: item.lastMealType ?? null });
}

/** "520 kcal", or null when the meal has no calories. A saved row shows the name and this, never the date. */
export const kcalLabel = (item: MealSearchItem): string | null => (item.macros.calories === null ? null : `${Math.round(item.macros.calories)} kcal`);

/** "520 kcal · 1 serving" for a recipe row. */
export const recipeRowMeta = (r: RecipeItem): string => `${Math.round(r.perServing.kcal)} kcal · 1 serving`;

/**
 * What typing in the one search box does. Saved has its own text; typing on Assigned moves to Recent, where the search
 * runs (the Assigned list is never filtered).
 */
export function searchTyped(tab: LogTab, text: string): { tab: LogTab; query?: string; savedQuery?: string } {
  if (tab === 'saved') return { tab, savedQuery: text };
  return { tab: (tab === 'assigned' || tab === 'favorites') && text.trim() !== '' ? 'search' : tab, query: text };
}

/** Tapping a chip: Assigned is an unfiltered list, so it clears the search text (Recent and Saved keep theirs). */
export const chipTapped = (key: LogTab): { tab: LogTab; clearQuery: boolean } => ({ tab: key, clearQuery: key === 'assigned' });

/** One row of Saved › Logged meals: what it is called, the small meal word above it (named meals) and the line under it. */
export type SavedMealRow<T extends MealSearchItem = OnceMeal> = { item: T; title: string; overline: string | null; meta: string };

/** Every number blank or 0. */
const noMacros = (m: MealSearchItem): boolean => Object.values(m.macros).every((v) => v === null || v === 0);

/**
 * Saved › Logged meals (MJ, 19 Dec): an unnamed meal is titled by its foods, as Meals you logged does ("Paneer paratha,
 * Mala kulfi, …"), with its meal word and kcal underneath; one with no foods (typed calories) keeps its meal word. A
 * named meal keeps its name with the meal word above it. Empty meals (no foods and every number blank or 0) are left
 * out; a 0 kcal meal with foods (black coffee) stays. `logged` is the client's recent foods (null: not loaded, so
 * nothing is hidden for having no foods); a meal's foods are found by its id.
 */
export function savedMealRows<T extends MealSearchItem>(items: readonly T[], logged: readonly LoggedItem[] | null): SavedMealRow<T>[] {
  const byMeal = new Map<string, LoggedItem[]>();
  for (const f of logged ?? []) {
    const list = byMeal.get(f.mealId);
    if (list) list.push(f);
    else byMeal.set(f.mealId, [f]);
  }
  const foodsOf = (m: MealSearchItem): LoggedItem[] => (m.lastMealId ? (byMeal.get(m.lastMealId) ?? []) : []);
  return items
    .filter((m) => !(noMacros(m) && logged !== null && foodsOf(m).length === 0))
    .map((m): SavedMealRow<T> => {
      const kcal = kcalLabel(m);
      if (!m.unnamed) return { item: m, title: m.name, overline: mealSlot(m), meta: kcal ?? '' };
      const names = [...foodsOf(m)].sort((a, b) => a.position - b.position).map((f) => f.name.trim());
      return names.length > 0
        ? { item: m, title: contentsLine(names), overline: null, meta: [m.name, kcal].filter(Boolean).join(' · ') }
        : { item: m, title: m.name, overline: null, meta: kcal ?? '' };
    });
}

export type FoodTag = 'Scanned' | 'Created';
/** The heading of Saved > Foods when there is nothing to list: a search with no match, or the selected chip's kind. */
export function savedFoodsEmptyTitle(query: string, tag: 'all' | FoodTag): string {
  if (query.trim()) return 'No foods match';
  return tag === 'all' ? 'No foods yet' : tag === 'Created' ? 'No created foods yet' : 'No scanned foods yet';
}
/** A food row of Saved > Foods: the food, its database id and why it is listed. */
export type SavedFoodRow<F> = { id: string; food: F; tag: FoodTag };
/** The tag chips above the list (board 6): All, Scanned, Created. */
export const FOOD_TAG_CHIPS: readonly { key: 'all' | FoodTag; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'Scanned', label: 'Scanned' },
  { key: 'Created', label: 'Created' },
];

/** Sort by on Saved > Foods (MJ, 24 Dec), in the menu's order. */
export type FoodSort = 'recent' | 'most_used' | 'protein' | 'calories';
export const FOOD_SORTS: readonly { key: FoodSort; label: string }[] = [
  { key: 'recent', label: 'Recently added' },
  { key: 'most_used', label: 'Most used' },
  { key: 'protein', label: 'Protein (high to low)' },
  { key: 'calories', label: 'Calories (low to high)' },
];
/** What a sort reads from a row: when it was added, the meals it was logged in, and the numbers shown on the row (null: none shown). */
export type FoodSortFacts = { addedAt: string | null; uses: number; kcal: number | null; protein: number | null };

/** Saved > Foods in the chosen order. Ties, and rows without the number, keep the newest-added order (those last). */
export function sortSavedFoods<R>(rows: readonly R[], sort: FoodSort, facts: (row: R) => FoodSortFacts): R[] {
  const list = rows.map((row) => ({ row, f: facts(row) }));
  const added = (f: FoodSortFacts) => (f.addedAt === null ? -Infinity : Date.parse(f.addedAt));
  const down = (a: number, b: number) => (a === b ? 0 : b > a ? 1 : -1);
  const value = (f: FoodSortFacts): number =>
    sort === 'most_used' ? f.uses : sort === 'protein' ? (f.protein ?? -Infinity) : sort === 'calories' ? -(f.kcal ?? Infinity) : 0;
  return list.sort((a, b) => down(value(a.f), value(b.f)) || down(added(a.f), added(b.f))).map((x) => x.row);
}

/** How many meals each food was logged in (the client's recent items). */
export function foodUses(logged: readonly LoggedItem[]): Map<string, number> {
  const meals = new Map<string, Set<string>>();
  for (const i of logged) meals.set(i.foodId, (meals.get(i.foodId) ?? new Set()).add(i.mealId));
  return new Map([...meals].map(([id, m]) => [id, m.size]));
}

/** When each food was last logged in a meal: a removed Saved food comes back when it is logged again, not only scanned. */
export function lastLoggedByFood(logged: readonly LoggedItem[]): Map<string, string> {
  const at = new Map<string, string>();
  for (const i of logged) at.set(i.foodId, laterOf(at.get(i.foodId), i.loggedAt ?? i.eatenAt) ?? i.eatenAt);
  return at;
}

/** The Undo bar after Remove: "Poha removed from list". A meal's list of foods is cut to its first one. */
export const removedMessage = (title: string): string => {
  const first = title.split(',')[0].trim();
  const name = first.length > 40 ? `${first.slice(0, 39).trimEnd()}…` : first;
  return `${name} removed from list`;
};

/**
 * Saved > Foods: scanned foods (newest first) then the foods the person created, one row per food (Scanned wins when
 * both apply), narrowed by a tag and a typed name or brand.
 */
export function savedFoodRows<F extends { snapshot: { name: string; brand?: string | null } }>(
  scanned: readonly { id: string; food: F }[],
  created: readonly { id: string; food: F }[],
  query: string,
  tag: 'all' | FoodTag,
): SavedFoodRow<F>[] {
  const seen = new Set<string>();
  const rows: SavedFoodRow<F>[] = [];
  for (const [list, t] of [[scanned, 'Scanned'], [created, 'Created']] as const) {
    for (const r of list) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      rows.push({ id: r.id, food: r.food, tag: t });
    }
  }
  const q = query.trim().toLowerCase();
  return rows.filter((r) => (tag === 'all' || r.tag === tag) && (q === '' || `${r.food.snapshot.name} ${r.food.snapshot.brand ?? ''}`.toLowerCase().includes(q)));
}
