// Client recipes (N2 PR7): the list tabs, search, servings and the lines the screens show. Pure, so it is unit tested.
// Wording: sovafit-ops/plans/nutrition/recipes-n4-wording.md (sections 6 and 7).
import { cookAmountText, groupThousands, marksFromDb, normalizeRecipeCategories, scaleGrams, stepAmount, type RecipeCategory, type RecipeForm, type RecipeFormIngredient, type RecipePhoto, type TextMark, recipeMicroRows } from '@caltracker/shared';
import type { RecipeMicroRow } from '@/components/food/recipe-micros';

export type RecipeNumbers = { kcal: number; protein: number; carbs: number; fat: number; fiber: number };

export type RecipeItem = {
  id: string;
  name: string;
  ownerRole: 'coach' | 'client';
  ownerId: string | null;
  /** The version a log points at (the recipe's current one). */
  versionId: string;
  yieldServings: number;
  gramsPerServing: number;
  perServing: RecipeNumbers;
  howTo: string;
  /** The bold and italic parts of `howTo`. */
  howToMarks: TextMark[];
  /** Optional notes (null = none). */
  notes: string | null;
  /** Optional short description (null = none). */
  description: string | null;
  /** Grams of the whole cooked dish (null = not set). */
  cookedWeightG: number | null;
  categories: RecipeCategory[];
  prepMinutes: number | null;
  cookMinutes: number | null;
  photo: RecipePhoto | null;
  updatedAt: string;
  /** When my coach shared it with me (null for my own recipes). */
  sharedAt: string | null;
  /** One serving's micronutrients (missing on a recipe cached before they were read). */
  microRows?: RecipeMicroRow[];
};

export type RecipeRow = {
  id: string;
  name: string;
  owner_id: string | null;
  owner_role: string;
  yield_servings: number | string;
  how_to: string;
  how_to_marks: unknown;
  notes: string | null;
  description: string | null;
  cooked_weight_g: number | string | null;
  categories: string[] | null;
  prep_minutes: number | null;
  cook_minutes: number | null;
  photo_path: string | null;
  photo_thumb_path: string | null;
  photo_width: number | null;
  photo_height: number | null;
  updated_at: string;
  current_version_id: string | null;
  deleted_at: string | null;
};

export type RecipeVersionRow = { id: string; kcal: number | string; protein_g: number | string; carbs_g: number | string; fat_g: number | string; fiber_g: number | string; grams_per_serving: number | string; sugar_g?: number | string; sat_fat_g?: number | string; sodium_mg?: number | string; micros?: unknown; unknown_nutrients?: string[] | null };

export const RECIPE_COLUMNS = 'id, name, owner_id, owner_role, yield_servings, how_to, how_to_marks, notes, description, cooked_weight_g, categories, prep_minutes, cook_minutes, photo_path, photo_thumb_path, photo_width, photo_height, updated_at, current_version_id, deleted_at';
export const RECIPE_VERSION_COLUMNS = 'id, kcal, protein_g, carbs_g, fat_g, fiber_g, grams_per_serving, sugar_g, sat_fat_g, sodium_mg, micros, unknown_nutrients';

/** The `micros` column: names with numbers, anything else left out. */
const numbersOnly = (m: unknown): Record<string, number> =>
  m && typeof m === 'object' ? Object.fromEntries(Object.entries(m).filter((e): e is [string, number] => typeof e[1] === 'number')) : {};

/** One recipe with its current version; null when it has none yet or was removed. */
export function recipeFromRows(r: RecipeRow, v: RecipeVersionRow | undefined, sharedAt: string | null): RecipeItem | null {
  if (r.deleted_at || !r.current_version_id || !v || v.id !== r.current_version_id) return null;
  return {
    id: r.id,
    name: r.name,
    ownerRole: r.owner_role === 'client' ? 'client' : 'coach',
    ownerId: r.owner_id,
    versionId: v.id,
    yieldServings: Number(r.yield_servings),
    gramsPerServing: Number(v.grams_per_serving),
    perServing: { kcal: Number(v.kcal), protein: Number(v.protein_g), carbs: Number(v.carbs_g), fat: Number(v.fat_g), fiber: Number(v.fiber_g) },
    // Only when the columns were read.
    microRows: v.sugar_g === undefined ? undefined : recipeMicroRows(
      { kcal: Number(v.kcal), protein: Number(v.protein_g), carbs: Number(v.carbs_g), fat: Number(v.fat_g), fiber: Number(v.fiber_g), sugar: Number(v.sugar_g), satFat: Number(v.sat_fat_g), sodium: Number(v.sodium_mg), micros: numbersOnly(v.micros) },
      v.unknown_nutrients ?? null,
    ),
    howTo: r.how_to,
    howToMarks: marksFromDb(r.how_to, r.how_to_marks),
    notes: r.notes?.trim() || null,
    description: r.description ?? null,
    cookedWeightG: r.cooked_weight_g === null ? null : Number(r.cooked_weight_g),
    categories: normalizeRecipeCategories(r.categories),
    prepMinutes: r.prep_minutes,
    cookMinutes: r.cook_minutes,
    photo:
      r.photo_path && r.photo_thumb_path && r.photo_width && r.photo_height
        ? { path: r.photo_path, thumbPath: r.photo_thumb_path, width: r.photo_width, height: r.photo_height }
        : null,
    updatedAt: r.updated_at,
    sharedAt,
  };
}

export type RecipeTab = 'coach' | 'mine' | 'favourites';
export const RECIPE_TABS: readonly { key: RecipeTab; label: string }[] = [
  { key: 'coach', label: 'From coach' },
  { key: 'mine', label: 'Mine' },
  { key: 'favourites', label: 'Favorites' },
];

/** The star's spoken label on a recipe page. */
export const recipeStarLabel = (starred: boolean): string => (starred ? 'Remove from favorites' : 'Add to favorites');

const byName = (a: RecipeItem, b: RecipeItem) => a.name.localeCompare(b.name);
const bySharedNewest = (a: RecipeItem, b: RecipeItem) => (a.sharedAt ?? '') < (b.sharedAt ?? '') ? 1 : (a.sharedAt ?? '') > (b.sharedAt ?? '') ? -1 : byName(a, b);

/** The list for a tab: coach recipes newest share first, mine and favourites A to Z. */
export function recipesForTab(all: readonly RecipeItem[], tab: RecipeTab, favourites: ReadonlySet<string>, me: string | null): RecipeItem[] {
  if (tab === 'coach') return all.filter((r) => r.ownerRole === 'coach').sort(bySharedNewest);
  if (tab === 'mine') return all.filter((r) => r.ownerRole === 'client' && me !== null && r.ownerId === me).sort(byName);
  return all.filter((r) => favourites.has(r.id)).sort(byName);
}

export function searchRecipes(list: readonly RecipeItem[], query: string): RecipeItem[] {
  const q = query.trim().toLowerCase();
  return q ? list.filter((r) => r.name.toLowerCase().includes(q)) : [...list];
}

/** The Recipes button's spoken label with a count badge: "2 new recipes from your coach". */
const EMPTY_TEXT: Record<RecipeTab, string> = {
  coach: 'Your coach has not shared a recipe with you yet.',
  mine: 'You have not made a recipe yet. Tap New recipe to build one.',
  favourites: 'Tap the star on a recipe to keep it here.',
};

/**
 * The line under the filters when nothing is listed, or null when it would not be true: while a load failed or the phone
 * has no signal the list is unknown, so "nothing shared yet" is hidden and only the error line shows.
 */
export function recipesEmptyText(tab: RecipeTab, status: 'loading' | 'ready' | 'offline' | 'failed', searching: boolean): string | null {
  if (status === 'failed' || status === 'offline') return null;
  return searching ? 'No recipes match that search.' : EMPTY_TEXT[tab];
}

export const newRecipesLabel = (n: number): string => `${n} new ${n === 1 ? 'recipe' : 'recipes'} from your coach`;
export const newSharesLine = (n: number): string => `Your coach shared ${n} new ${n === 1 ? 'recipe' : 'recipes'}.`;

export function toggleFavourite(favs: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(favs);
  if (!next.delete(id)) next.add(id);
  return next;
}

export const stepServings = stepAmount;

const round1 = (n: number) => Math.round(n * 10) / 10;

/** The numbers for `servings` servings (kcal whole, the rest to 0.1). Display only; the server works out what a log stores. */
export function scaledNumbers(r: RecipeItem, servings: number): { kcal: number; protein: number; carbs: number; fat: number; grams: number } {
  return {
    kcal: Math.round(r.perServing.kcal * servings),
    protein: round1(r.perServing.protein * servings),
    carbs: round1(r.perServing.carbs * servings),
    fat: round1(r.perServing.fat * servings),
    grams: round1(r.gramsPerServing * servings),
  };
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const trim = (n: number) => String(Math.round(n * 100) / 100);

/** A printed number with its thousands comma ("41,103"). Never for a box someone types in. */
const printed = (n: number): string => groupThousands(String(n));

/** Whole grams as printed on the page: "1,500 g". */
export const gramsText = (grams: number): string => `${printed(Math.round(grams))} g`;
/** The recipe page's big number: "1,197" (the unit is set smaller beside it), or a dash while nothing can be worked out. */
export const kcalNumber = (kcal: number | undefined): string => (kcal === undefined ? '—' : printed(kcal));
/** A macro tile's number: "42.6 g", "19,949.8 g", or a dash. */
export const macroTileText = (grams: number | undefined): string => (grams === undefined ? '—' : `${printed(grams)} g`);
export const servingLine = (gramsPerServing: number): string => `1 serving is ${printed(Math.round(gramsPerServing))}\u00A0g`;
export const makesLine = (yieldServings: number): string => `Makes ${trim(yieldServings)} ${plural(yieldServings, 'serving', 'servings')}`;
export const logLabel = (servings: number): string => `Log ${trim(servings)} ${plural(servings, 'serving', 'servings')}`;

/** How many shares arrived after the last time I looked (all of them before I ever looked). ISO times compare as text. */
export const newShareCount = (times: readonly string[], seenAt: string | null): number => (seenAt ? times.filter((t) => t > seenAt).length : times.length);

/** "Just shared": a coach recipe shared after I last looked. */
export const isJustShared = (r: RecipeItem, seenAt: string | null): boolean => r.sharedAt !== null && (seenAt === null || r.sharedAt > seenAt);

const amount = (n: number) => String(Math.round(n * 100) / 100);

/** The edit form for one of my recipes. Everything the recipe has is carried over, cooked weight included (it has no other home on screen). */
export function formFromRecipe(r: RecipeItem, ingredients: RecipeFormIngredient[]): RecipeForm {
  return {
    name: r.name,
    yieldServings: amount(r.yieldServings),
    cookedWeightG: r.cookedWeightG === null ? '' : String(r.cookedWeightG),
    howTo: r.howTo,
    howToMarks: r.howToMarks,
    notes: r.notes ?? '',
    description: r.description ?? '',
    categories: r.categories,
    prepMinutes: r.prepMinutes === null ? '' : String(r.prepMinutes),
    cookMinutes: r.cookMinutes === null ? '' : String(r.cookMinutes),
    ingredients,
  };
}

/** The recipes in a category (all when none is picked). */
export const filterByCategory = (list: readonly RecipeItem[], category: RecipeCategory | null): RecipeItem[] =>
  category === null ? [...list] : list.filter((r) => r.categories.includes(category));

/**
 * The first time this phone looks, shares that already exist count as seen: returns the time to store (the newest
 * share, or `now` when there are none yet so the first share that comes later is new), else null once a time is stored.
 */
export function baselineSeenAt(times: readonly string[], seenAt: string | null, now: string): string | null {
  if (seenAt !== null) return null;
  return times.length === 0 ? now : times.reduce((a, b) => (b > a ? b : a));
}

/**
 * Width of the servings box between − and + on the recipe page (picture: 14 px from the number to each round button).
 * The box is at least a 44 pt tap target; digits of the 22 px number are about 13 px wide, a point or comma about 6.
 */
export function servingsBoxWidth(text: string, fontScale: number = 1): number {
  let w = 0;
  for (const c of text) w += c >= '0' && c <= '9' ? 13 : 6;
  return Math.max(44, Math.ceil(w * Math.max(1, fontScale)) + 28);
}

/**
 * The recipe name on the page's top card, at any text size: its words, each measured alone (a line may break at a
 * space and after a hyphen, nowhere else).
 */
export function nameWords(name: string): string[] {
  return name.replace(/-/g, '- ').split(/\s+/).filter((w) => w !== '');
}

/** The name never shrinks under this part of its size: a word still too wide then breaks, as it did before. */
export const NAME_MIN_FIT = 0.4;

/**
 * How far the recipe name shrinks so that its widest word stays whole on one line of the card (Fable look, 27 Dec
 * 2026: at the largest text it broke inside words, "Sunda / y / vegeta / ble"). `widestWord` and `available` are in
 * points at the phone's text size; 1 (nothing changes) while either is unknown and whenever the word fits.
 */
export function nameFit(widestWord: number | null, available: number | null): number {
  if (widestWord === null || available === null || !(widestWord > 0) || !(available > 0)) return 1;
  // One point spare: a measured word that is exactly as wide as the line can still wrap.
  if (widestWord <= available - 1) return 1;
  return Math.max(NAME_MIN_FIT, Math.floor(((available - 1) / widestWord) * 100) / 100);
}

/** How many lines of a recipe's description show before "See more". */
export const DESCRIPTION_LINES = 2;
/** Whether the whole description (its line count when nothing is cut off) needs "See more". */
export const descriptionIsLong = (lines: number): boolean => lines > DESCRIPTION_LINES;

/** The heading over the ingredients: the amounts under it are for this many servings. */
export const ingredientsTitle = (cook: number): string => `Ingredients for ${trim(cook)}`;

/** One ingredient's amount while cooking `cook` servings. `changed` is true when it differs from the saved amount (shown in the accent colour). */
export function cookAmountLine(grams: number, cook: number, makes: number): { text: string; changed: boolean } {
  const scaled = cook === makes ? null : scaleGrams(grams, cook, makes);
  if (scaled === null) return { text: gramsText(grams), changed: false };
  return { text: scaled < 0.5 ? cookAmountText(scaled) : gramsText(scaled), changed: true };
}
