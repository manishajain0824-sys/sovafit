import { addDays, contentsLine, searchMeals, mealTypeOf, type DefaultMeal, type IsoDate, type LoggedItem, type MealSearchItem } from '@caltracker/shared';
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

const SAVED_LIMIT = 50;

/** What the coach assigned: the coach's meals, in the order they were given. */
export const assignedMeals = (items: readonly MealSearchItem[]): MealSearchItem[] => items.filter((i) => i.source === 'coach');

/** The client's own logged meals, newest first, optionally narrowed by a typed name. */
export function loggedMeals(items: readonly MealSearchItem[], query: string): MealSearchItem[] {
  const own = items.filter((i) => i.source === 'own');
  if (query.trim() !== '') return searchMeals(own, query, SAVED_LIMIT);
  return [...own].sort((a, b) => (b.lastEatenAt ?? '').localeCompare(a.lastEatenAt ?? '') || a.name.localeCompare(b.name)).slice(0, SAVED_LIMIT);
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
export type SavedMealRow = { item: MealSearchItem; title: string; overline: string | null; meta: string };

/** Every number blank or 0. */
const noMacros = (m: MealSearchItem): boolean => Object.values(m.macros).every((v) => v === null || v === 0);

/**
 * Saved › Logged meals (MJ, 19 Dec): an unnamed meal is titled by its foods, as Meals you logged does ("Paneer paratha,
 * Mala kulfi, …"), with its meal word and kcal underneath; one with no foods (typed calories) keeps its meal word. A
 * named meal keeps its name with the meal word above it. Empty meals (no foods and every number blank or 0) are left
 * out; a 0 kcal meal with foods (black coffee) stays. `logged` is the client's recent foods (null: not loaded, so
 * nothing is hidden for having no foods); a meal's foods are found by its id.
 */
export function savedMealRows(items: readonly MealSearchItem[], logged: readonly LoggedItem[] | null): SavedMealRow[] {
  const byMeal = new Map<string, LoggedItem[]>();
  for (const f of logged ?? []) {
    const list = byMeal.get(f.mealId);
    if (list) list.push(f);
    else byMeal.set(f.mealId, [f]);
  }
  const foodsOf = (m: MealSearchItem): LoggedItem[] => (m.lastMealId ? (byMeal.get(m.lastMealId) ?? []) : []);
  return items
    .filter((m) => !(noMacros(m) && logged !== null && foodsOf(m).length === 0))
    .map((m): SavedMealRow => {
      const kcal = kcalLabel(m);
      if (!m.unnamed) return { item: m, title: m.name, overline: mealSlot(m), meta: kcal ?? '' };
      const names = [...foodsOf(m)].sort((a, b) => a.position - b.position).map((f) => f.name.trim());
      return names.length > 0
        ? { item: m, title: contentsLine(names), overline: null, meta: [m.name, kcal].filter(Boolean).join(' · ') }
        : { item: m, title: m.name, overline: null, meta: kcal ?? '' };
    });
}

export type FoodTag = 'Scanned' | 'Created';
/** A food row of Saved > Foods: the food, its database id and why it is listed. */
export type SavedFoodRow<F> = { id: string; food: F; tag: FoodTag };
/** The tag chips above the list (board 6): All, Scanned, Created. */
export const FOOD_TAG_CHIPS: readonly { key: 'all' | FoodTag; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'Scanned', label: 'Scanned' },
  { key: 'Created', label: 'Created' },
];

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
