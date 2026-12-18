import { addDays, foodDayLabel, searchMeals, suggestedMealForDate, type DefaultMeal, type IsoDate, type MealSearchItem } from '@caltracker/shared';
import { searchRecipes, type RecipeItem } from './recipes-logic';

/** Log meal (Log meal and recipe page mockups, A): four tabs, Search is the one that opens first. */
export type LogTab = 'assigned' | 'search' | 'manual' | 'saved';
export const LOG_TABS: readonly { key: LogTab; label: string }[] = [
  { key: 'assigned', label: 'Assigned' },
  { key: 'search', label: 'Search' },
  { key: 'manual', label: 'Manual' },
  { key: 'saved', label: 'Saved' },
];

/** Saved holds what the client logged by hand ("Logged meals") and their recipes. */
export type SavedKind = 'meals' | 'recipes';
export const SAVED_KINDS: readonly { key: SavedKind; label: string }[] = [
  { key: 'meals', label: 'Logged meals' },
  { key: 'recipes', label: 'Recipes' },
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
  return Number.isNaN(d.getTime()) ? null : suggestedMealForDate(d);
}

/** "520 kcal", or null when the meal has no calories. A saved row shows the name and this, never the date. */
export const kcalLabel = (item: MealSearchItem): string | null => (item.macros.calories === null ? null : `${Math.round(item.macros.calories)} kcal`);

/** "520 kcal · 1 serving" for a recipe row. */
export const recipeRowMeta = (r: RecipeItem): string => `${Math.round(r.perServing.kcal)} kcal · 1 serving`;

/** Which day chip is on: Today, Yesterday, or "other" (a date picked with Go to date). */
export type DayChip = 'today' | 'yesterday' | 'other';
export const dayChipOf = (day: IsoDate, today: IsoDate): DayChip => (day === today ? 'today' : day === addDays(today, -1) ? 'yesterday' : 'other');

/** The day a Today / Yesterday chip picks. */
export const dayForChip = (chip: 'today' | 'yesterday', today: IsoDate): IsoDate => (chip === 'today' ? today : addDays(today, -1));

/** The Go to date chip's words: "Go to date" until a date other than today or yesterday is picked, then that date ("Mon 8 Dec"). */
export const goToDateLabel = (day: IsoDate, today: IsoDate): string => (dayChipOf(day, today) === 'other' ? foodDayLabel(day, today) : 'Go to date');
