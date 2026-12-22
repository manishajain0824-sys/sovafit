// Hand list of everyday foods for the simpler food search. Each entry points at ONE real reference food (`sourceName` is
// the exact `foods.name`, `servingLabel` an exact label from that row's servings); the app looks the row up by name and
// shows the row's own numbers. Nothing here is invented: no composite foods, no made-up servings.
//
// Plain names (`displayName`) may be shorter, but never change what the food is: fat free, nonfat, raw, cooked, dry,
// frozen, decaf, with/without salt, skin and the like stay (locked by test/food/everyday-foods.test.ts).
// Verified against the local reference data on 22 Dec 2026.

export type EverydayFood = {
  readonly id: string;
  readonly displayName: string;
  readonly sourceName: string;
  readonly servingLabel: string;
  /** A drink: its volume serving may be shown in cup / fl oz / ml (see foodResultLine). */
  readonly liquid?: true;
  /** Other ways people type it (synonyms, word order). One-letter typos are handled by the search. */
  readonly aliases: readonly string[];
};

type Seed = Omit<EverydayFood, 'id'>;

export function everydayId(displayName: string): string {
  const dashed = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  // Trim dashes with indexes (a regex like /^-+|-+$/ is flagged as polynomial on long input).
  let start = 0;
  let end = dashed.length;
  while (start < end && dashed[start] === '-') start++;
  while (end > start && dashed[end - 1] === '-') end--;
  return dashed.slice(start, end);
}

const SEEDS: readonly Seed[] = [
  { displayName: 'Egg', sourceName: 'Eggs, Grade A, Large, egg whole', servingLabel: '1 whole without shell', aliases: ['eggs', 'chicken egg', 'whole egg'] },
  { displayName: 'Egg white', sourceName: 'Eggs, Grade A, Large, egg white', servingLabel: '1 white', aliases: ['egg whites', 'white of egg'] },
  { displayName: 'Egg yolk', sourceName: 'Eggs, Grade A, Large, egg yolk', servingLabel: '1 yolk', aliases: ['egg yolks'] },
  { displayName: 'Hard-boiled egg', sourceName: 'Egg, whole, cooked, hard-boiled', servingLabel: '1 large', aliases: ['boiled egg', 'boiled eggs', 'hard boiled eggs'] },
  { displayName: 'Scrambled egg', sourceName: 'Egg, whole, cooked, scrambled', servingLabel: '1 large', aliases: ['scrambled eggs'] },
  { displayName: 'Coffee, black', sourceName: 'Coffee, brewed', servingLabel: '1 cup (8 fl oz)', liquid: true, aliases: ['cold brew', 'cold brew coffee', 'black coffee', 'coffee', 'brewed coffee', 'filter coffee'] },
  { displayName: 'Decaf coffee', sourceName: 'Coffee, brewed, decaffeinated', servingLabel: '1 cup (8 fl oz)', liquid: true, aliases: ['decaffeinated coffee', 'coffee decaf'] },
  { displayName: 'Espresso', sourceName: 'Coffee, espresso', servingLabel: '1 espresso cup (2 fl oz)', liquid: true, aliases: ['espresso shot', 'shot of espresso'] },
  { displayName: 'Mozzarella, fat free', sourceName: 'Cheese, Mozzarella, nonfat or fat free', servingLabel: '1 cup, shredded', aliases: ['nonfat mozzarella', 'fat free mozzarella', 'skim mozzarella'] },
  { displayName: 'Mozzarella, part skim', sourceName: 'Cheese, Mozzarella, part skim', servingLabel: '1 slice', aliases: [] },
  { displayName: 'Milk, whole', sourceName: 'Milk, whole', servingLabel: '1 cup', liquid: true, aliases: ['full fat milk', 'whole milk', 'full cream milk'] },
  { displayName: 'Milk, 2%', sourceName: 'Milk, reduced fat (2%)', servingLabel: '1 cup', liquid: true, aliases: ['semi skimmed milk', 'reduced fat milk', '2 percent milk'] },
  { displayName: 'Milk, fat free', sourceName: 'Milk, nonfat, fluid, without added vitamin A and vitamin D (fat free or skim)', servingLabel: '1 cup', liquid: true, aliases: ['skim milk', 'skimmed milk', 'nonfat milk'] },
  { displayName: 'Almond milk, unsweetened', sourceName: 'Almond milk, unsweetened', servingLabel: '1 cup', liquid: true, aliases: ['almond milk'] },
  { displayName: 'Orange juice, from concentrate', sourceName: 'Orange juice, chilled, includes from concentrate', servingLabel: '1 cup', liquid: true, aliases: ['oj', 'juice'] },
  { displayName: 'Banana, raw', sourceName: 'Bananas, raw', servingLabel: '1 medium (7" to 7-7/8" long)', aliases: [] },
  { displayName: 'Oats, dry', sourceName: 'Cereals, oats, regular and quick, not fortified, dry', servingLabel: '1 cup', aliases: ['oatmeal', 'rolled oats', 'porridge oats'] },
  { displayName: 'Cheddar cheese', sourceName: 'Cheese, cheddar', servingLabel: '1 slice', aliases: ['cheddar'] },
  { displayName: 'Parmesan, grated', sourceName: 'Cheese, parmesan, grated', servingLabel: '1 tablespoon', aliases: ['parmigiano', 'parmesan cheese'] },
  { displayName: 'Feta', sourceName: 'Cheese, feta', servingLabel: '1 cup, crumbled', aliases: [] },
  { displayName: 'Cottage cheese, 1% fat', sourceName: 'Cheese, cottage, lowfat, 1% milkfat', servingLabel: '1 cup (not packed)', aliases: ['cottage cheese'] },
  { displayName: 'Whole wheat bread', sourceName: 'Bread, whole-wheat, commercially prepared', servingLabel: '1 slice', aliases: ['wholemeal bread', 'brown bread'] },
  { displayName: 'White bread', sourceName: 'Bread, white, commercially prepared', servingLabel: '1 slice', aliases: ['bread'] },
  { displayName: 'Broccoli, raw', sourceName: 'Broccoli, raw', servingLabel: '1 chopped', aliases: [] },
  { displayName: 'Carrots, raw', sourceName: 'Carrots, raw', servingLabel: '1 cup chopped', aliases: [] },
  { displayName: 'Butter, salted', sourceName: 'Butter, salted', servingLabel: '1 pat (1" sq, 1/3" high)', aliases: [] },
  { displayName: 'Chicken breast, skinless, roasted', sourceName: 'Chicken, broilers or fryers, breast, meat only, cooked, roasted', servingLabel: '0.5 breast, bone and skin removed', aliases: ['chicken', 'roast chicken', 'chicken breast'] },
  { displayName: 'Chicken breast with skin, raw', sourceName: 'Chicken, broilers or fryers, breast, meat and skin, raw', servingLabel: '0.5 breast, bone removed', aliases: ['chicken', 'raw chicken', 'chicken breast'] },
  { displayName: 'Avocado, raw', sourceName: 'Avocados, raw, all commercial varieties', servingLabel: '1 cup, cubes', aliases: [] },
  { displayName: 'Apple, raw', sourceName: 'Apples, raw, with skin (Includes foods for USDA\'s Food Distribution Program)', servingLabel: '1 cup, quartered or chopped', aliases: [] },
  { displayName: 'Brown rice, cooked', sourceName: 'Rice, brown, long-grain, cooked (Includes foods for USDA\'s Food Distribution Program)', servingLabel: '1 cup', aliases: ['rice brown'] },
  { displayName: 'White rice, cooked', sourceName: 'Rice, white, long-grain, regular, enriched, cooked', servingLabel: '1 cup', aliases: ['rice', 'plain rice', 'steamed rice'] },
  { displayName: 'Black beans, boiled, no salt', sourceName: 'Beans, black, mature seeds, cooked, boiled, without salt', servingLabel: '1 cup', aliases: [] },
  { displayName: 'Kidney beans, boiled, no salt', sourceName: 'Beans, kidney, all types, mature seeds, cooked, boiled, without salt', servingLabel: '1 cup', aliases: [] },
  { displayName: 'Lentils, boiled, no salt', sourceName: 'Lentils, mature seeds, cooked, boiled, without salt', servingLabel: '1 cup', aliases: [] },
  { displayName: 'Chickpeas, boiled, no salt', sourceName: 'Chickpeas (garbanzo beans, bengal gram), mature seeds, cooked, boiled, without salt', servingLabel: '1 cup', aliases: ['garbanzo beans', 'garbanzo'] },
  { displayName: 'Grape tomatoes, raw', sourceName: 'Tomatoes, grape, raw', servingLabel: '5 tomatoes', aliases: ['cherry tomatoes', 'cherry tomato', 'tomatoes cherry', 'tomato cherry', 'tomatoes grape', 'small tomatoes'] },
  { displayName: 'Tomatoes, raw', sourceName: 'Tomatoes, red, ripe, raw, year round average', servingLabel: '1 medium whole (2-3/5" dia)', aliases: [] },
  { displayName: 'Greek yoghurt, nonfat', sourceName: 'Yogurt, Greek, plain, nonfat', servingLabel: '1 container', aliases: ['greek yogurt', 'yogurt greek', 'plain greek yogurt', 'yogurt'] },
  { displayName: 'Olive oil', sourceName: 'Oil, olive, salad or cooking', servingLabel: '1 tablespoon', aliases: ['oil'] },
  { displayName: 'Honey', sourceName: 'Honey', servingLabel: '1 tbsp', aliases: [] },
  { displayName: 'Peanut butter, smooth, with salt', sourceName: 'Peanut butter, smooth style, with salt', servingLabel: '2 tablespoon', aliases: ['peanut butter', 'pb'] },
  { displayName: 'Cucumber, raw', sourceName: 'Cucumber, raw', servingLabel: '1 cup', aliases: [] },
  { displayName: 'Spinach, raw', sourceName: 'Spinach, raw', servingLabel: '1 cup', aliases: [] },
  { displayName: 'Onion, raw', sourceName: 'Onions, raw', servingLabel: '1 medium (2-1/2" dia)', aliases: [] },
  { displayName: 'Orange, raw', sourceName: 'Oranges, raw, all commercial varieties', servingLabel: '1 fruit (2-5/8" dia)', aliases: [] },
  { displayName: 'Baked potato with skin, no salt', sourceName: 'Potatoes, baked, flesh and skin, without salt', servingLabel: '1 potato medium', aliases: ['potato', 'jacket potato'] },
  { displayName: 'Tuna, canned in water, drained', sourceName: 'Fish, tuna, light, canned in water, drained solids (Includes foods for USDA\'s Food Distribution Program)', servingLabel: '1 can', aliases: ['tuna', 'canned tuna'] },
  { displayName: 'Salmon, raw', sourceName: 'Fish, salmon, Atlantic, farmed, raw', servingLabel: '3 oz', aliases: [] },
  { displayName: 'Spaghetti, cooked, no salt', sourceName: 'Pasta, cooked, enriched, without added salt', servingLabel: '1 cup spaghetti not packed', aliases: ['pasta', 'spaghetti'] },
  { displayName: 'Mushrooms, raw', sourceName: 'Mushrooms, white, raw', servingLabel: '1 cup, pieces or slices', aliases: [] },
  { displayName: 'Red pepper, raw', sourceName: 'Peppers, sweet, red, raw', servingLabel: '1 cup, chopped', aliases: ['bell pepper', 'red bell pepper', 'capsicum'] },
  { displayName: 'Sweet corn, raw', sourceName: 'Corn, sweet, yellow, raw', servingLabel: '1 cup', aliases: ['corn', 'maize'] },
  { displayName: 'Green peas, raw', sourceName: 'Peas, green, raw', servingLabel: '1 cup', aliases: ['peas'] },
  { displayName: 'Mango, raw', sourceName: 'Mangos, raw', servingLabel: '1 cup pieces', aliases: [] },
  { displayName: 'Pineapple, raw', sourceName: 'Pineapple, raw, all varieties', servingLabel: '1 cup, chunks', aliases: [] },
  { displayName: 'Grapes, raw', sourceName: 'Grapes, red or green (European type, such as Thompson seedless), raw', servingLabel: '1 cup', aliases: [] },
  { displayName: 'Romaine lettuce, raw', sourceName: 'Lettuce, cos or romaine, raw', servingLabel: '1 bunch', aliases: ['cos lettuce'] },
  { displayName: 'Iceberg lettuce, raw', sourceName: 'Lettuce, iceberg (includes crisphead types), raw', servingLabel: '1 cup shredded', aliases: [] },
  { displayName: 'Lemon juice, raw', sourceName: 'Lemon juice, raw', servingLabel: '1 cup', liquid: true, aliases: [] },
];

export const EVERYDAY_FOODS: readonly EverydayFood[] = SEEDS.map((s) => ({ ...s, id: everydayId(s.displayName) }));
