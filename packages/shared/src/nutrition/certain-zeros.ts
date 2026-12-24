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

type Rule = { categories: readonly string[]; plain: RegExp; carbsMax: number; zeros: readonly CertainZero[] };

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
  { categories: ['Dairy and Egg Products', 'Fats and Oils'], plain: /^(oil|butter|lard|fat), /i, carbsMax: 1, zeros: ['fiber'] },
  { categories: ['Sweets'], plain: /^sugars?, (granulated|white|turbinado)\b/i, carbsMax: 100, zeros: ['fiber', 'satFat'] },
];

// A word that says something was added or done to the food. Vitamins A and D in milk are the only additions that are fine.
const NOT_PLAIN =
  /bread|batter|flour|breadcrumb|stuff|season|marinat|sauce|gravy|glaze|flavou?r|cured|smoked|canned|bacon|sausage|patt(y|ies)|nugget|\bsticks?\b|\broll|loaf|deli|luncheon|imitation|surimi|substitute|additive|solution|enhanced|added|contains|mix|blend|spread|salad|chocolate|cocoa|dry|dried|powder|condensed|evaporated|filled|malted|omelet|scrambled|restaurant/i;
const VITAMINS = /,?\s*(with|without) added (nonfat milk solids(, without added)?|vitamins?)( a)?( and)?( vitamin)?( d)?\b/gi;

/** The numbers that are certainly 0 in this food when USDA does not give them. */
export function certainZeros(food: UsdaFood): readonly CertainZero[] {
  const name = food.name.trim().replace(VITAMINS, '');
  const { carbs } = food;
  if (carbs === null || NOT_PLAIN.test(name)) return [];
  const rule = RULES.find((r) => r.categories.includes(food.category) && r.plain.test(name) && carbs <= r.carbsMax);
  return rule?.zeros ?? [];
}
