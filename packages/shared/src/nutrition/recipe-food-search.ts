// The coach recipe form's "Add ingredient" search (`search_recipe_foods`) and how an ingredient line reads.
import { refAttribution } from '../food/ref-food';
import type { FoodHit, LoggableFood } from './food-client';
import { emptyNutrients, scaleNutrients, servingChoices, type FoodSnapshot, type FoodSource } from './food-nutrients';
import { ingredientGrams, type RecipeFormIngredient } from './recipe-form';

export const RECIPE_SEARCH_PAGE = 20;
/** The database refuses a later page than this. */
export const RECIPE_SEARCH_MAX_OFFSET = 600;

export type RecipeFoodGroup = 'used' | 'everyday' | 'more';

export type RecipeFoodHit = {
  group: RecipeFoodGroup;
  food: LoggableFood;
  shortName: string;
  detail: string | null;
  /** The natural serving label ("1 medium"); null = grams. */
  defaultServing: string | null;
  /** How many "more" foods there are in all (only on "more" rows). */
  moreTotal: number | null;
};

const num = (v: unknown): number => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0;
};
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/** `search_recipe_foods` rows, in the database's order. Rows without ids, a name or a known group are skipped. */
export function parseRecipeFoodRows(rows: unknown): RecipeFoodHit[] {
  if (!Array.isArray(rows)) return [];
  const out: RecipeFoodHit[] = [];
  for (const r of rows as (Record<string, unknown> | null)[]) {
    if (!r) continue;
    const group = r.grp;
    const versionId = text(r.version_id);
    const foodId = text(r.food_id);
    const name = text(r.name);
    if ((group !== 'used' && group !== 'everyday' && group !== 'more') || !versionId || !foodId || !name) continue;
    const source: FoodSource = r.kind === 'custom' || r.kind === 'usda' || r.kind === 'off' ? r.kind : 'ref';
    const per100g = { ...emptyNutrients(), kcal: num(r.kcal), protein: num(r.protein_g), carbs: num(r.carbs_g), fat: num(r.fat_g), fiber: num(r.fiber_g) };
    // The search answer has no sugar, saturated fat or sodium: not known. The saved recipe takes them from the database.
    per100g.unknown = [...(r.fiber_g === null || r.fiber_g === undefined ? (['fiber'] as const) : []), 'sugar', 'satFat', 'sodium'];
    const servings: FoodSnapshot['servings'] = [];
    for (const s of Array.isArray(r.servings) ? (r.servings as ({ label?: unknown; grams?: unknown } | null)[]) : []) {
      const label = text(s?.label);
      if (label && num(s?.grams) > 0) servings.push({ label, grams: num(s?.grams) });
    }
    out.push({
      group,
      shortName: text(r.short_name) ?? name,
      detail: text(r.detail),
      defaultServing: text(r.default_serving),
      moreTotal: typeof r.more_total === 'number' ? r.more_total : null,
      food: {
        versionId,
        source,
        attribution: source === 'ref' ? refAttribution(text(r.source_id) ?? '') : null,
        foodId: source === 'custom' ? foodId : null,
        snapshot: { name, brand: text(r.brand), source, per100g, servings },
      },
    });
  }
  return out;
}

/** A found food as a new ingredient line: 1 of its natural serving when it has one, else 100 grams. */
export function lineForHit(hit: RecipeFoodHit): RecipeFormIngredient {
  const { food, defaultServing } = hit;
  const natural = servingChoices(food.snapshot.servings).find((o) => o.label === defaultServing);
  return { foodVersionId: food.versionId, snapshot: food.snapshot, servingLabel: natural?.label ?? 'g', quantity: natural ? 1 : 100 };
}

/** The bold short name and grey detail line of a saved ingredient, which only keeps the food's full name. */
export function foodNameParts(food: Pick<FoodSnapshot, 'name' | 'brand' | 'source'>): { shortName: string; detail: string | null } {
  const comma = food.name.indexOf(',');
  if (food.source === 'custom' || comma < 0) return { shortName: food.name, detail: food.brand };
  return { shortName: food.name.slice(0, comma).trim(), detail: food.name.slice(comma + 1).trim() || food.brand };
}

const PLURALS: Record<string, string> = { clove: 'cloves', slice: 'slices', piece: 'pieces', egg: 'eggs', fruit: 'fruits', fillet: 'fillets', breast: 'breasts', thigh: 'thighs', patty: 'patties', stalk: 'stalks', link: 'links' };

/** What the unit box says for a serving label: "1 medium (7\" long)" reads "medium", 3 of "1 clove" read "cloves". */
export function unitText(label: string, quantity: number): string {
  const bare = label.startsWith('1 ') ? label.slice(2).split('(')[0]!.trim() || label : label;
  return quantity > 1 ? (PLURALS[bare] ?? bare) : bare;
}

export const ingredientKcal = (ing: RecipeFormIngredient): number => scaleNutrients(ing.snapshot.per100g, ingredientGrams(ing)).kcal;

export const ingredientsKcal = (list: readonly RecipeFormIngredient[]): number => list.reduce((sum, i) => sum + ingredientKcal(i), 0);

export type RecipeFoodName = { shortName: string; detail: string | null };

/** `recipe_food_names` rows: each saved ingredient's short name and detail line, by food version id. */
export function parseRecipeFoodNames(rows: unknown): Record<string, RecipeFoodName> {
  const out: Record<string, RecipeFoodName> = {};
  for (const r of Array.isArray(rows) ? (rows as (Record<string, unknown> | null)[]) : []) {
    const versionId = text(r?.version_id);
    const shortName = text(r?.short_name);
    if (versionId && shortName) out[versionId] = { shortName, detail: text(r?.detail) };
  }
  return out;
}

/** Live USDA results not already among the local rows (same name and brand), each once. */
export function newUsdaHits(usda: readonly FoodHit[], local: readonly RecipeFoodHit[]): FoodHit[] {
  const key = (name: string, brand: string | null) => `${name}|${brand ?? ''}`.toLowerCase();
  const seen = new Set(local.map((h) => key(h.food.snapshot.name, h.food.snapshot.brand)));
  return usda.filter((h) => {
    const k = key(h.name, h.brand);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** A USDA food once saved by opening it: a "more" row that starts at 1 of its first serving, else 100 grams. */
export function recipeHitFromUsda(food: LoggableFood): RecipeFoodHit {
  return { group: 'more', food, ...foodNameParts(food.snapshot), defaultServing: food.snapshot.servings[0]?.label ?? null, moreTotal: null };
}
