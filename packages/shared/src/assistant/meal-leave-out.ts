// What a meal plan leaves out, and whether a recipe or food can be trusted to leave it out (design spec, section 2
// item 20). Pure words, no model: the names and the ingredient list decide. A recipe without an ingredient list, or a
// packaged ingredient whose contents nobody wrote down, is never assumed safe: it comes back as 'unknown'.

/** One ingredient of a recipe. `packaged`: a branded or coach-made food, so its own contents are not known. */
export type MealIngredient = { name: string; packaged: boolean };
export type LeaveOut = { label: string; words: readonly string[]; not: readonly string[]; strict: boolean };
export type LeaveOutCheck = { state: 'clear' } | { state: 'has'; label: string; found: string } | { state: 'unknown'; label: string };
/** `ingredients` null: no ingredient list. */
export type Checkable = { name: string; ingredients: readonly MealIngredient[] | null };

type Group = { label: string; words: readonly string[]; not?: readonly string[]; strict?: boolean };

const MEATS = ['meat', 'beef', 'steak', 'veal', 'brisket', 'sirloin', 'pastrami', 'pork', 'bacon', 'ham', 'gammon', 'prosciutto', 'salami', 'pepperoni', 'chorizo', 'sausage', 'pancetta', 'lard', 'lamb', 'mutton', 'chicken', 'turkey', 'duck', 'goat', 'venison', 'bison', 'liver', 'gelatin', 'gelatine', 'burger', 'hot dog', 'mince'];
const FISH = ['fish', 'salmon', 'tuna', 'cod', 'haddock', 'trout', 'mackerel', 'sardine', 'anchovy', 'anchovies', 'tilapia', 'halibut', 'sea bass', 'bass', 'snapper', 'herring', 'pollock', 'swordfish', 'catfish', 'hake', 'monkfish', 'surimi', 'roe', 'caviar', 'worcestershire sauce'];
const SHELLFISH = ['shellfish', 'shrimp', 'prawn', 'crab', 'lobster', 'clam', 'mussel', 'oyster', 'scallop', 'squid', 'calamari', 'octopus', 'crayfish', 'langoustine', 'cockle', 'cuttlefish'];
const DAIRY = ['dairy', 'milk', 'cheese', 'butter', 'cream', 'yogurt', 'yoghurt', 'whey', 'casein', 'ghee', 'kefir', 'paneer', 'ricotta', 'mozzarella', 'parmesan', 'cheddar', 'feta', 'halloumi', 'brie', 'gouda', 'mascarpone', 'custard', 'latte', 'labneh', 'skyr', 'quark', 'curd', 'buttermilk', 'half and half'];
const NOT_DAIRY = ['peanut butter', 'almond butter', 'cashew butter', 'nut butter', 'cocoa butter', 'butter bean', 'butter lettuce', 'almond milk', 'soy milk', 'soya milk', 'oat milk', 'rice milk', 'coconut milk', 'coconut cream', 'coconut yogurt', 'cream of tartar', 'bean curd', 'dairy free'];
const EGGS = ['egg', 'mayonnaise', 'mayo', 'aioli', 'meringue', 'omelette', 'omelet', 'frittata', 'quiche'];
const ONION = ['onion', 'garlic', 'shallot', 'leek', 'scallion', 'chive', 'aioli'];

const GROUPS = {
  peanuts: { label: 'peanuts', strict: true, words: ['peanut', 'groundnut', 'satay', 'mixed nut', 'nut', 'nut butter'], not: ['pine nut', 'brazil nut'] },
  tree_nuts: { label: 'tree nuts', strict: true, words: ['almond', 'cashew', 'walnut', 'pecan', 'pistachio', 'hazelnut', 'macadamia', 'brazil nut', 'pine nut', 'nut', 'nut butter', 'praline', 'marzipan', 'nutella', 'pesto'] },
  fish: { label: 'fish (not shellfish)', strict: true, words: FISH },
  shellfish: { label: 'shellfish', strict: true, words: SHELLFISH },
  soy: { label: 'soy', strict: true, words: ['soy', 'soya', 'soybean', 'tofu', 'tempeh', 'edamame', 'miso', 'natto', 'tamari', 'teriyaki'] },
  eggs: { label: 'eggs', strict: true, words: EGGS },
  dairy: { label: 'dairy (milk, butter, cheese, yogurt)', strict: true, words: DAIRY, not: NOT_DAIRY },
  gluten: {
    label: 'gluten (wheat, barley, rye, oats)',
    strict: true,
    words: ['gluten', 'wheat', 'bread', 'toast', 'pasta', 'flour', 'barley', 'rye', 'oat', 'oatmeal', 'porridge', 'couscous', 'bulgur', 'seitan', 'noodle', 'tortilla', 'cracker', 'spaghetti', 'macaroni', 'penne', 'fusilli', 'lasagna', 'lasagne', 'bagel', 'pita', 'naan', 'roti', 'chapati', 'semolina', 'farro', 'spelt', 'biscuit', 'cookie', 'cake', 'pastry', 'croissant', 'muffin', 'pancake', 'waffle', 'cereal', 'granola', 'muesli', 'breadcrumb', 'panko', 'bun', 'wrap', 'beer', 'malt', 'soy sauce', 'sourdough', 'pizza'],
    not: ['rice flour', 'corn flour', 'almond flour', 'coconut flour', 'chickpea flour', 'corn tortilla', 'rice noodle', 'rice cake', 'gluten free'],
  },
  sesame: { label: 'sesame', strict: true, words: ['sesame', 'tahini', 'hummus', 'houmous', 'halva', 'zaatar'] },
  pork: { label: 'pork', words: ['pork', 'bacon', 'ham', 'gammon', 'prosciutto', 'salami', 'pepperoni', 'chorizo', 'sausage', 'pancetta', 'lard', 'hot dog'] },
  beef: { label: 'beef', words: ['beef', 'steak', 'veal', 'brisket', 'sirloin', 'pastrami', 'burger'] },
  lamb: { label: 'lamb', words: ['lamb', 'mutton'] },
  chicken: { label: 'chicken', words: ['chicken'] },
  mushrooms: { label: 'mushrooms', words: ['mushroom', 'shiitake', 'portobello', 'porcini', 'truffle'] },
  onion_garlic: { label: 'onion and garlic', words: ONION },
  spicy: { label: 'spicy food', words: ['spicy', 'chili', 'chilli', 'chile', 'jalapeno', 'cayenne', 'habanero', 'sriracha', 'hot sauce', 'harissa', 'gochujang'] },
  olives: { label: 'olives', words: ['olive'], not: ['olive oil'] },
  meat: { label: 'meat', words: MEATS },
  vegetarian: { label: 'meat and fish', words: [...MEATS, ...FISH, ...SHELLFISH] },
  vegan: { label: 'all animal foods', words: [...MEATS, ...FISH, ...SHELLFISH, ...DAIRY, ...EGGS, 'honey'], not: NOT_DAIRY },
  jain: { label: 'meat, fish, eggs and root vegetables', words: [...MEATS, ...FISH, ...SHELLFISH, ...EGGS, ...ONION, 'potato', 'potatoes', 'carrot', 'beet', 'beetroot', 'radish', 'turnip', 'ginger', 'honey', 'mushroom'] },
  halal: { label: 'pork and alcohol', words: ['pork', 'bacon', 'ham', 'gammon', 'prosciutto', 'salami', 'pepperoni', 'chorizo', 'pancetta', 'lard', 'gelatin', 'gelatine', 'wine', 'beer', 'rum', 'brandy', 'vodka', 'liqueur'], not: ['wine vinegar'] },
} satisfies Record<string, Group>;
type GroupKey = keyof typeof GROUPS;

/** What coaches call the groups. */
const SAID: Record<string, readonly GroupKey[]> = {
  peanut: ['peanuts'],
  nut: ['peanuts', 'tree_nuts'],
  'tree nut': ['tree_nuts'],
  fish: ['fish'],
  seafood: ['fish', 'shellfish'],
  shellfish: ['shellfish'],
  soy: ['soy'],
  soya: ['soy'],
  egg: ['eggs'],
  dairy: ['dairy'],
  milk: ['dairy'],
  lactose: ['dairy'],
  gluten: ['gluten'],
  wheat: ['gluten'],
  sesame: ['sesame'],
  pork: ['pork'],
  beef: ['beef'],
  lamb: ['lamb'],
  chicken: ['chicken'],
  mushroom: ['mushrooms'],
  'onion and garlic': ['onion_garlic'],
  'spicy food': ['spicy'],
  spicy: ['spicy'],
  spice: ['spicy'],
  olive: ['olives'],
  meat: ['meat'],
  'animal product': ['vegan'],
  'non vegetarian': ['vegetarian'],
  'non vegan': ['vegan'],
};

/** Lower case, no accents, one space between words, hyphens as spaces. */
const norm = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const singular = (s: string): string => (/(ss|us|is)$/.test(s) || s.length < 4 ? s : s.replace(/ies$/, 'y').replace(/(sh|ch|x|o)es$/, '$1').replace(/s$/, ''));
const has = (text: string, word: string): boolean => new RegExp(`(^| )${norm(word)}(s|es)?( |$)`).test(text);
const fromGroup = (k: GroupKey): LeaveOut => {
  const g: Group = GROUPS[k];
  return { label: g.label, words: g.words, not: g.not ?? [], strict: g.strict ?? false };
};

/** The coach's words ("peanuts", "no fish") as what to look for. Words we have no group for are looked for as typed. */
export function leaveOuts(said: readonly string[], strict = false): LeaveOut[] {
  const out = new Map<string, LeaveOut>();
  for (const raw of said) {
    const typed = norm(raw).replace(/^(no|any|all|without|avoid|allergic to|allergy to) /, '').replace(/ (allergy|allergies)$/, '');
    if (!typed) continue;
    const keys = SAID[typed] ?? SAID[singular(typed)];
    const found = keys ? keys.map(fromGroup) : [{ label: typed, words: /^(shrimp|prawn)s?$/.test(typed) ? ['shrimp', 'prawn'] : [singular(typed), typed], not: [], strict }];
    for (const l of found) out.set(l.label, l);
  }
  return [...out.values()];
}

/** A client's own food notes (keys and words of client_food_notes). For the coach's card only, never for the model. */
export type SavedFoodNotes = { diet: readonly string[]; cannotEat: readonly string[]; leaveOut: readonly string[]; own: readonly string[]; leaveOutOwn: readonly string[] };
export function savedLeaveOuts(n: SavedFoodNotes): LeaveOut[] {
  const keyed = [...n.cannotEat, ...n.diet, ...n.leaveOut].filter((k): k is GroupKey => Object.hasOwn(GROUPS, k)).map(fromGroup);
  const out = new Map<string, LeaveOut>();
  for (const l of [...keyed, ...leaveOuts(n.own, true), ...leaveOuts(n.leaveOutOwn)]) if (!out.has(l.label)) out.set(l.label, l);
  return [...out.values()];
}

// Foods made of several things: without their own list, nobody can say there is no peanut in them.
const MADE_OF = ['mix', 'bar', 'granola', 'muesli', 'sauce', 'dressing', 'soup', 'stew', 'paste', 'spread', 'seasoning', 'stock', 'broth', 'bouillon', 'marinade', 'pesto', 'sausage', 'burger', 'patty', 'pizza', 'sandwich', 'cookie', 'cake', 'biscuit', 'cereal', 'protein powder', 'shake', 'ice cream', 'chocolate', 'candy', 'dip', 'bread', 'cracker', 'pie', 'lasagna', 'salad', 'nugget', 'curry', 'gravy', 'pudding', 'muffin', 'pastry', 'snack', 'bite'];
const PLAIN = ['tomato paste', 'tomato sauce', 'rice cake', 'salad leaves'];
const madeOf = (text: string): boolean => !PLAIN.some((p) => has(text, p)) && MADE_OF.some((w) => has(text, w));

/**
 * What is in a food from the food search. A plain one (banana, rice) is only itself: its name says it all. A mix, or a
 * food the coach typed in, has no list anyone wrote down.
 */
export const foodIngredients = (name: string, own: boolean): readonly MealIngredient[] | null => (own || madeOf(norm(name)) ? null : []);

export function checkLeaveOut(item: Checkable, out: LeaveOut): LeaveOutCheck {
  for (const part of [item.name, ...(item.ingredients ?? []).map((i) => i.name)]) {
    const text = out.not.reduce((t, n) => t.replace(new RegExp(`(^| )${norm(n)}(s|es)?(?= |$)`, 'g'), ' '), norm(part)).replace(/ +/g, ' ').trim();
    if (out.words.some((w) => has(text, w))) return { state: 'has', label: out.label, found: part };
  }
  if (item.ingredients === null) return { state: 'unknown', label: out.label };
  if (out.strict && item.ingredients.some((i) => i.packaged || madeOf(norm(i.name)))) return { state: 'unknown', label: out.label };
  return { state: 'clear' };
}

/** The worst answer over everything left out: has, then unknown, then clear. */
export function checkAll(item: Checkable, outs: readonly LeaveOut[]): LeaveOutCheck {
  const all = outs.map((o) => checkLeaveOut(item, o));
  return all.find((c) => c.state === 'has') ?? all.find((c) => c.state === 'unknown') ?? { state: 'clear' };
}
