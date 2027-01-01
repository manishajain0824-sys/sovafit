/**
 * N2 PR 6: the coach's recipe builder and share picker, pure (no storage, no UI). The numbers come from
 * food-nutrients.ts (`recipeTotals`), so the screen, the save and the client app agree. Wording: sovafit-ops/plans/nutrition/recipes-n4-wording.md.
 */
import {
  MAX_RECIPE_INGREDIENTS,
  gramsForServing,
  recipeTotals,
  servingChoices,
  type FoodSnapshot,
  type RecipeTotals,
} from './food-nutrients';
import { parseNutrient } from './food-client';
import {
  RECIPE_DESCRIPTION_MAX,
  isRecipeDescriptionValid,
  isValidRecipeMinutes,
  normalizeRecipeCategories,
  normalizeRecipeDescription,
  type RecipeCategory,
} from './recipe-categories';
import { marksToDb, trimMarked, type TextMark } from './recipe-marks';

/** The private storage bucket of recipe photos (`{workspace}/{recipe}-{photo}.{webp|jpg}` plus `-thumb`). */
export const RECIPE_PHOTO_BUCKET = 'recipe-photos';

export const RECIPE_LIMITS = { nameMax: 40, howToMax: 4000, notesMax: 1000, descriptionMax: RECIPE_DESCRIPTION_MAX, yieldMin: 1, yieldMax: 100, ingredientsMax: MAX_RECIPE_INGREDIENTS, cookedMaxG: 100000, quantityMax: 10000 } as const;

export type RecipeFormIngredient = {
  /** The saved food version this line points at (the server takes the numbers from it, never from the browser). */
  foodVersionId: string;
  snapshot: FoodSnapshot;
  servingLabel: string;
  quantity: number;
};

export type RecipeForm = {
  name: string;
  /** Typed text, so a half-typed number is not rewritten. */
  yieldServings: string;
  cookedWeightG: string;
  howTo: string;
  /** Bold and italic in `howTo`. Left out = not known here: the server keeps them while the text is the same. */
  howToMarks?: TextMark[];
  /** Optional notes (up to 1,000 characters; blank = none). Left out = the server keeps the saved ones. */
  notes?: string;
  /** Optional short intro under the name (up to 500 characters; blank = none). */
  description: string;
  categories: RecipeCategory[];
  /** Typed whole minutes, empty = not set. */
  prepMinutes: string;
  cookMinutes: string;
  ingredients: RecipeFormIngredient[];
};

export const emptyRecipeForm = (): RecipeForm => ({ name: '', yieldServings: '4', cookedWeightG: '', howTo: '', description: '', categories: [], prepMinutes: '', cookMinutes: '', ingredients: [] });

const numberOf = (text: string): number | null => (text.trim().length > 20 ? null : parseNutrient(text));

/** Servings the recipe makes: 1 to 100, two decimals at most; null when the text is not a usable number. */
export function parseYield(text: string): number | null {
  const n = numberOf(text);
  if (n === null || n < RECIPE_LIMITS.yieldMin || n > RECIPE_LIMITS.yieldMax) return null;
  return Math.round(n * 100) / 100;
}

/** Cooked weight in grams: empty is fine (null); `'invalid'` for anything else that is not a positive number. */
export function parseCookedWeight(text: string): number | null | 'invalid' {
  if (text.trim() === '') return null;
  const n = numberOf(text);
  if (n === null || n <= 0 || n > RECIPE_LIMITS.cookedMaxG) return 'invalid';
  return Math.round(n * 10) / 10;
}

/** Prep or cook minutes: empty is fine (null); `'invalid'` unless a whole number from 0 to 1440. */
export function parseMinutes(text: string): number | null | 'invalid' {
  const t = text.trim();
  if (t === '') return null;
  if (!/^\d+$/.test(t)) return 'invalid';
  const n = Number(t);
  return isValidRecipeMinutes(n) ? n : 'invalid';
}

/** The grams of one ingredient line: its chosen serving times the amount (a serving the food no longer lists counts as 0). */
export function ingredientGrams(ing: RecipeFormIngredient): number {
  const option = servingChoices(ing.snapshot.servings).find((o) => o.label === ing.servingLabel);
  return option ? gramsForServing(option, ing.quantity) : 0;
}

/** What the server gets for each ingredient line: no nutrients, the database reads those from the saved food version. */
export type RecipeLine = Pick<RecipeFormIngredient, 'foodVersionId' | 'servingLabel' | 'quantity'>;
export type RecipeFields = Pick<RecipeForm, 'name' | 'yieldServings' | 'cookedWeightG' | 'howTo'> & Partial<Pick<RecipeForm, 'description' | 'categories' | 'prepMinutes' | 'cookMinutes' | 'howToMarks' | 'notes'>> & { ingredients: RecipeLine[] };

/** The phone editor's three steps: 1 Details, 2 Ingredients, 3 Instructions. */
export type RecipeStep = 1 | 2 | 3;
export type RecipeProblem = { step: RecipeStep; message: string };

function fieldProblems(form: RecipeFields): RecipeProblem[] {
  const out: RecipeProblem[] = [];
  const add = (step: RecipeStep, message: string) => out.push({ step, message });
  const name = form.name.trim();
  if (name === '') add(1, 'Give the recipe a name.');
  else if (name.length > RECIPE_LIMITS.nameMax) add(1, `The name can be up to ${RECIPE_LIMITS.nameMax} characters.`);
  if (parseYield(form.yieldServings) === null) add(1, `Servings it makes: a number from ${RECIPE_LIMITS.yieldMin} to ${RECIPE_LIMITS.yieldMax}.`);
  if (parseCookedWeight(form.cookedWeightG) === 'invalid') add(1, 'Cooked weight: a number of grams, or leave it empty.');
  if (parseMinutes(form.prepMinutes ?? '') === 'invalid') add(1, 'Prep time: whole minutes, or leave it empty.');
  if (parseMinutes(form.cookMinutes ?? '') === 'invalid') add(1, 'Cook time: whole minutes, or leave it empty.');
  if (form.ingredients.length === 0) add(2, 'Add at least one ingredient.');
  else if (form.ingredients.length > RECIPE_LIMITS.ingredientsMax) add(2, `A recipe can have up to ${RECIPE_LIMITS.ingredientsMax} ingredients.`);
  else if (form.ingredients.some((i) => !(i.quantity > 0) || i.quantity > RECIPE_LIMITS.quantityMax || i.servingLabel.trim() === '')) add(2, 'Every ingredient needs an amount.');
  if (!isRecipeDescriptionValid(form.description)) add(1, `The description can be up to ${RECIPE_LIMITS.descriptionMax} characters.`);
  if (form.howTo.length > RECIPE_LIMITS.howToMax) add(3, `How to make it can be up to ${RECIPE_LIMITS.howToMax} characters.`);
  if ((form.notes ?? '').trim().length > RECIPE_LIMITS.notesMax) add(3, `Notes can be up to ${RECIPE_LIMITS.notesMax} characters.`);
  return out;
}

function formProblems(form: RecipeForm): RecipeProblem[] {
  const out = fieldProblems(form);
  // A serving the food no longer lists has no grams: the amount would count as nothing.
  if (out.length === 0 && form.ingredients.some((i) => ingredientGrams(i) <= 0)) out.push({ step: 2, message: 'Every ingredient needs an amount.' });
  return out;
}

/** Problems checkable without the foods' numbers (the server runs this too). Empty = fine. */
export const recipeFieldProblems = (form: RecipeFields): string[] => fieldProblems(form).map((p) => p.message);

/** Plain-words problems that stop a save in the browser, in the order the form shows them. Empty = good to save. */
export const recipeFormProblems = (form: RecipeForm): string[] => formProblems(form).map((p) => p.message);

/** What stops a save, on the earliest step that has something missing: the phone goes to that step and names it. Null = good to save. */
export function firstRecipeProblem(form: RecipeForm): RecipeProblem | null {
  return formProblems(form).reduce<RecipeProblem | null>((first, p) => (first === null || p.step < first.step ? p : first), null);
}

/** The live per-serving numbers while the coach builds; null until there is an ingredient and a valid servings number. */
export function recipeDraftTotals(form: RecipeForm): RecipeTotals | null {
  const yieldServings = parseYield(form.yieldServings);
  if (yieldServings === null || form.ingredients.length === 0) return null;
  const cooked = parseCookedWeight(form.cookedWeightG);
  return recipeTotals(
    form.ingredients.map((i) => ({ snapshot: i.snapshot, grams: ingredientGrams(i) })),
    yieldServings,
    cooked === 'invalid' ? null : cooked,
  );
}

export type RecipePhoto = { path: string; thumbPath: string; width: number; height: number };

/**
 * The two arguments of the `save_recipe` function. The server works out grams and nutrients itself.
 * A description left out (undefined) is not sent, so the server keeps the saved one; blank clears it.
 */
export function saveRecipeArgs(workspaceId: string, id: string, form: RecipeFields, photo: RecipePhoto | null): { p_recipe: Record<string, unknown>; p_ingredients: Record<string, unknown>[] } {
  const cooked = parseCookedWeight(form.cookedWeightG);
  const prep = parseMinutes(form.prepMinutes ?? '');
  const cook = parseMinutes(form.cookMinutes ?? '');
  const how = trimMarked(form.howTo, form.howToMarks ?? []);
  return {
    p_recipe: {
      workspace_id: workspaceId,
      id,
      name: form.name.trim(),
      yield_servings: parseYield(form.yieldServings),
      cooked_weight_g: cooked === 'invalid' ? null : cooked,
      how_to: how.text,
      ...(form.howToMarks === undefined ? {} : { how_to_marks: marksToDb(how.text, how.marks) }),
      ...(form.notes === undefined ? {} : { notes: form.notes.trim() || null }),
      ...(form.description === undefined ? {} : { description: normalizeRecipeDescription(form.description) }),
      categories: normalizeRecipeCategories(form.categories),
      prep_minutes: prep === 'invalid' ? null : prep,
      cook_minutes: cook === 'invalid' ? null : cook,
      photo: photo ? { path: photo.path, thumb_path: photo.thumbPath, width: photo.width, height: photo.height } : null,
    },
    p_ingredients: form.ingredients.map((i) => ({ food_version_id: i.foodVersionId, serving_label: i.servingLabel, quantity: i.quantity })),
  };
}

// ---- Share picker -------------------------------------------------------------------------------------------------

export type ShareClient = { id: string; name: string; hasIt: boolean };

/** Clients matching the search (name contains the text, any case); everyone when it is empty. */
export function filterShareClients(clients: readonly ShareClient[], query: string): ShareClient[] {
  const q = query.trim().toLowerCase();
  return q === '' ? [...clients] : clients.filter((c) => c.name.toLowerCase().includes(q));
}

/** Clients that can still be picked: not locked because they already have the recipe. */
export const pickableClients = (clients: readonly ShareClient[]): ShareClient[] => clients.filter((c) => !c.hasIt);

/** Tick or untick one client. A locked client (already has it) can never be picked. */
export function togglePicked(picked: ReadonlySet<string>, clients: readonly ShareClient[], id: string): Set<string> {
  const next = new Set(picked);
  const client = clients.find((c) => c.id === id);
  if (!client || client.hasIt) return next;
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Select all: adds every shown client who does not have the recipe yet (locked ones are skipped). */
export function selectAllShown(picked: ReadonlySet<string>, shown: readonly ShareClient[]): Set<string> {
  const next = new Set(picked);
  for (const c of pickableClients(shown)) next.add(c.id);
  return next;
}

/** The ids to send: only picked clients that exist in the list and do not have the recipe (the server is idempotent too). Capped at 200 per call. */
export function idsToShare(picked: ReadonlySet<string>, clients: readonly ShareClient[]): string[] {
  return pickableClients(clients).filter((c) => picked.has(c.id)).map((c) => c.id).slice(0, 200);
}

export const shareButtonLabel = (n: number): string => (n === 0 ? 'Share' : n === 1 ? 'Share with 1 client' : `Share with ${n} clients`);
export const pickedLabel = (n: number): string => `${n} picked`;

// ---- Lists and labels ---------------------------------------------------------------------------------------------

const group = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** "457 kcal · 44 g protein per serving" for a list row (wording: recipes-n4-wording.md, owner review 17 Dec). */
export function recipeMetaLine(perServing: { kcal: number; protein: number }): string {
  const protein = Math.round(perServing.protein * 10) / 10;
  return `${group(perServing.kcal)} kcal · ${protein} g protein per serving`;
}

/** "about 25 min", "about 1 h 30 min" (a time the coach estimated, so always "about"). */
export function minutesLine(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `about ${m} min`;
  return m === 0 ? `about ${h} h` : `about ${h} h ${m} min`;
}

/** "Prep about 15 min · Cook about 30 min"; null when neither time is set. A time of 0 is left out like one not set ("Cook about 0 min" says nothing). */
export function recipeTimesLine(prep: number | null, cook: number | null): string | null {
  const parts = [prep ? `Prep ${minutesLine(prep)}` : null, cook ? `Cook ${minutesLine(cook)}` : null].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** The recipe page's one time: prep and cook together, "30 min" or "1 h 30 min"; null when neither is set. */
export function recipeTotalTimeLine(prep: number | null, cook: number | null): string | null {
  const total = (prep ?? 0) + (cook ?? 0);
  return total > 0 ? minutesLine(total).replace(/^about /, '') : null;
}

/** "Whole recipe: 1,828 kcal, 1,397 g, 4 servings". */
export function recipeWholeLine(totals: { kcal: number; grams: number; servings: number }): string {
  const s = Math.round(totals.servings * 100) / 100;
  return `Whole recipe: ${group(totals.kcal)} kcal, ${group(totals.grams)} g, ${s} ${s === 1 ? 'serving' : 'servings'}`;
}

/** Who gets a recipe or coach Meal: the clients picked for it, or every client. */
export type RecipeAudience = 'picked' | 'all';

/** "All clients" / "Shared with 3" / "Not shared" for a list row. */
export function recipeSharedLabel(count: number, audience: RecipeAudience = 'picked'): string {
  if (audience === 'all') return 'All clients';
  return count === 0 ? 'Not shared' : `Shared with ${count}`;
}
