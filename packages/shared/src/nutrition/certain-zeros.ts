// USDA leaves out many numbers that are really 0 (fiber in a chicken breast). Read as "not known", one plain chicken
// breast would hide the fiber of a whole recipe. This rule says which missing numbers are certainly 0 by what the food is.
// It never replaces a number USDA gives, and anything mixed, breaded, flavoured, processed or doubtful gets no answer.
// No imports: scripts/food-seed/usda-ref.ts runs this file directly in Node.

export type CertainZero = 'fiber' | 'satFat';

export type UsdaFood = {
  /** USDA's food category ("Poultry Products"). SR Legacy and Foundation foods only: a branded label is never judged. */
  category: string;
  name: string;
  /** Per 100 g. Fiber is a part of the carbs, so a "plain" meat with carbs is not plain. */
  carbs: number | null;
};

type Rule = { categories: readonly string[]; plain: RegExp; not?: RegExp; carbsMax: number; zeros: readonly CertainZero[] };

// Dairy with less fat than normal, or grated, is often thickened or dusted with starch or cellulose.
const CHANGED_DAIRY = /reduced|low[- ]?fat|non-?fat|fat[- ]free|skim|light|grated|shredded|crumbled|process|product|fruit|vanilla|thickened|gum|whipped/i;

const RULES: readonly Rule[] = [
  {
    categories: ['Beef Products', 'Pork Products', 'Lamb, Veal, and Game Products', 'Poultry Products'],
    plain: /^(beef|pork|lamb|veal|game meat|bison|goat|chicken|turkey|duck|goose|quail|pheasant),/i,
    carbsMax: 1,
    zeros: ['fiber'],
  },
  {
    categories: ['Finfish and Shellfish Products'],
    plain: /^(fish|crustaceans|mollusks|cod|halibut|lobster|mahi mahi|scallops|sea bass|snapper|snow crab|squid|swordfish|tuna|salmon|shrimp)\b/i,
    carbsMax: 5,
    zeros: ['fiber'],
  },
  { categories: ['Dairy and Egg Products'], plain: /^(egg, (whole|white|yolk)|eggs, grade a), /i, carbsMax: 3, zeros: ['fiber'] },
  { categories: ['Dairy and Egg Products'], plain: /^milk, (whole|reduced fat|lowfat|nonfat|producer|fluid|goat|sheep|buffalo)\b/i, carbsMax: 6, zeros: ['fiber'] },
  {
    // Natural cheeses by name. Cottage, cream and ricotta cheese are left out: they often hold gums.
    categories: ['Dairy and Egg Products'],
    plain: /^cheese, (blue|brick|brie|camembert|cheddar|cheshire|colby|cotija|edam|feta|fontina|goat|gouda|gruyere|limburger|monterey|mozzarella, (whole|low moisture, whole) milk|muenster|oaxaca|parmesan|port de salut|provolone|queso|romano|roquefort|swiss|tilsit|white, queso)\b/i,
    not: CHANGED_DAIRY,
    carbsMax: 6,
    zeros: ['fiber'],
  },
  { categories: ['Dairy and Egg Products'], plain: /^yogurt, (greek, )?plain\b/i, not: CHANGED_DAIRY, carbsMax: 8, zeros: ['fiber'] },
  { categories: ['Dairy and Egg Products'], plain: /^cream, (fluid, )?(heavy|half and half)\b/i, not: CHANGED_DAIRY, carbsMax: 6, zeros: ['fiber'] },
  { categories: ['Dairy and Egg Products', 'Fats and Oils'], plain: /^(oil|butter|lard|fat), /i, carbsMax: 1, zeros: ['fiber'] },
  { categories: ['Sweets'], plain: /^sugars?, (granulated|white|turbinado)\b/i, carbsMax: 100, zeros: ['fiber', 'satFat'] },
];

// A word that says something was added or done to the food. Vitamins A and D in milk are the only additions that are fine.
const NOT_PLAIN =
  /bread|batter|flour|breadcrumb|stuff|season|marinat|sauce|gravy|glaze|flavou?r|cured|smoked|canned|bacon|sausage|patt(y|ies)|nugget|\bsticks?\b|\broll|loaf|deli|luncheon|imitation|surimi|substitute|additive|solution|enhanced|added|contains|mix|blend|spread|salad|chocolate|cocoa|dry|dried|powder|condensed|evaporated|filled|malted|omelet|scrambled|restaurant/i;
// At most one space in front: an open-ended run of spaces makes this slow on a long blank name.
const VITAMINS = /,?\s?(with|without) added (nonfat milk solids(, without added)?|vitamins?)( a)?( and)?( vitamin)?( d)?\b/gi;

/** The numbers that are certainly 0 in this food when USDA does not give them. */
export function certainZeros(food: UsdaFood): readonly CertainZero[] {
  const name = food.name.trim().replace(VITAMINS, '');
  const { carbs } = food;
  if (carbs === null || NOT_PLAIN.test(name)) return [];
  const rule = RULES.find((r) => r.categories.includes(food.category) && r.plain.test(name) && !r.not?.test(name) && carbs <= r.carbsMax);
  return rule?.zeros ?? [];
}

export type PartOfZero = 'fiber' | 'sugar' | 'addedSugar' | 'satFat';

/**
 * Arithmetic, for any food (barcode foods too): fiber and sugars are part of the carbs and saturated fat is part of the
 * fat, so a stated 0 leaves nothing for them. Pass the numbers as the source gives them, before any rounding, clamping or
 * filling in: null (not given), 0.4 and -0.4 all say nothing.
 */
export function partsOfZero(source: { carbs: number | null; fat: number | null }): readonly PartOfZero[] {
  return [...(source.carbs === 0 ? (['fiber', 'sugar', 'addedSugar'] as const) : []), ...(source.fat === 0 ? (['satFat'] as const) : [])];
}
