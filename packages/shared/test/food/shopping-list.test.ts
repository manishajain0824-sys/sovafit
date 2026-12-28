import { describe, expect, it } from 'vitest';
import {
  COMMON_SHOPPING_ITEMS,
  SHOPPING_LIMITS,
  addItemsSuggestions,
  formatShoppingAmount,
  listNameProblem,
  mergeShoppingLines,
  newOwnItems,
  planShoppingLines,
  shoppingFromText,
  shoppingIsLiquid,
  shoppingLineKey,
  shoppingListText,
  shoppingSummary,
  shoppingWeek,
  shoppingWeekLabel,
  type ShoppingMeal,
  type ShoppingRecipe,
} from '../../src/food/shopping-list';

const bowl: ShoppingRecipe = {
  totalGrams: 1000,
  yieldServings: 4,
  ingredients: [
    { name: 'Chicken breast', grams: 360 },
    { name: 'Basmati rice', grams: 200 },
    { name: 'Broccoli', grams: 400 },
  ],
};
const bake: ShoppingRecipe = { totalGrams: 800, yieldServings: 2, ingredients: [{ name: 'Salmon fillet', grams: 320 }, { name: 'broccoli', grams: 200 }] };
const recipes = { vBowl: bowl, vBake: bake };

describe('planShoppingLines', () => {
  it('scales recipe ingredients by planned grams / total grams', () => {
    const days: ShoppingMeal[][] = [[{ kind: 'recipe', name: 'Chicken rice bowl', versionId: 'vBowl', grams: 500 }]];
    const lines = planShoppingLines(days, recipes, {});
    expect(lines.map((l) => [l.name, l.qty, l.unit, l.meal])).toEqual([
      ['Chicken breast', 180, 'g', 'Chicken rice bowl'],
      ['Basmati rice', 100, 'g', 'Chicken rice bowl'],
      ['Broccoli', 200, 'g', 'Chicken rice bowl'],
    ]);
  });

  it('scales picked recipes by servings / yield', () => {
    const lines = planShoppingLines([[{ kind: 'recipe', name: 'Salmon tray bake', versionId: 'vBake', servings: 1 }]], recipes, {});
    expect(lines.map((l) => l.qty)).toEqual([160, 100]);
  });

  it('keeps a food item as one line with its grams', () => {
    const lines = planShoppingLines([[{ kind: 'food', name: 'Greek yogurt, plain', grams: 150 }]], {}, {});
    expect(lines).toEqual([{ name: 'Greek yogurt, plain', unit: 'g', qty: 150, meal: 'Greek yogurt, plain', occ: '0:0', unavailable: false }]);
  });

  it('gives one fallback line when a recipe cannot be read', () => {
    const lines = planShoppingLines([[{ kind: 'recipe', name: 'Salmon tray bake', versionId: 'gone', grams: 400 }]], recipes, {});
    expect(lines).toEqual([{ name: 'Salmon tray bake', unit: 'none', qty: null, meal: 'Salmon tray bake', occ: '0:0', unavailable: true }]);
  });

  it('splits a coach meal into its ingredient lines, and falls back to its name', () => {
    const lines = planShoppingLines(
      [[{ kind: 'coach_meal', name: 'Egg wrap', coachMealId: 'c1' }, { kind: 'coach_meal', name: 'Shake', coachMealId: 'c2' }, { kind: 'coach_meal', name: 'Old', coachMealId: 'gone' }]],
      {},
      { c1: '- 2 eggs\n• 1 tortilla\n\n  ', c2: '' },
    );
    expect(lines.map((l) => [l.name, l.unit, l.qty, l.meal])).toEqual([
      ['2 eggs', 'none', null, 'Egg wrap'],
      ['1 tortilla', 'none', null, 'Egg wrap'],
      ['Shake', 'none', null, 'Shake'],
      ['Old', 'none', null, 'Old'],
    ]);
  });

  it('skips quick entries and empty picks, and an empty week has no lines', () => {
    expect(planShoppingLines([[{ kind: 'skip' }], []], recipes, {})).toEqual([]);
    expect(planShoppingLines([], recipes, {})).toEqual([]);
  });

  it('caps names at the item-name limit', () => {
    const long = 'x'.repeat(120);
    expect(planShoppingLines([[{ kind: 'food', name: long, grams: 10 }]], {}, {})[0]!.name).toHaveLength(SHOPPING_LIMITS.itemName);
  });
});

describe('mergeShoppingLines', () => {
  const week: ShoppingMeal[][] = [
    [{ kind: 'recipe', name: 'Chicken rice bowl', versionId: 'vBowl', grams: 500 }],
    [{ kind: 'recipe', name: 'Chicken rice bowl', versionId: 'vBowl', grams: 500 }, { kind: 'recipe', name: 'Salmon tray bake', versionId: 'vBake', grams: 400 }],
  ];

  it('sums the same food across recipes and days, counting meals', () => {
    const merged = mergeShoppingLines(planShoppingLines(week, recipes, {}));
    const broccoli = merged.find((l) => l.name === 'Broccoli')!;
    expect(broccoli.qty).toBe(500);
    expect(broccoli.meals).toEqual(['Chicken rice bowl', 'Salmon tray bake']);
    expect(broccoli.mealCount).toBe(3);
    expect(merged.map((l) => l.name)).toEqual(['Basmati rice', 'Broccoli', 'Chicken breast', 'Salmon fillet']);
  });

  it('keeps different units as two lines', () => {
    const merged = mergeShoppingLines([
      { name: 'Milk', unit: 'g', qty: 200, meal: 'Oats', occ: 'a', unavailable: false },
      { name: 'milk', unit: 'none', qty: null, meal: 'Shake', occ: 'b', unavailable: false },
    ]);
    expect(merged).toHaveLength(2);
  });

  it('counts a meal once when its recipe lists a food twice', () => {
    const merged = mergeShoppingLines([
      { name: 'Onion', unit: 'g', qty: 50, meal: 'Curry', occ: 'a', unavailable: false },
      { name: 'onion', unit: 'g', qty: 50, meal: 'Curry', occ: 'a', unavailable: false },
    ]);
    expect(merged).toEqual([{ key: shoppingLineKey('Onion', 'g'), name: 'Onion', unit: 'g', qty: 100, meals: ['Curry'], mealCount: 1, unavailable: false }]);
  });
});

describe('shoppingLineKey', () => {
  it('is stable across case, accents and punctuation, and keeps the unit', () => {
    expect(shoppingLineKey('Greek Yogurt, plain', 'g')).toBe(shoppingLineKey('greek  yogurt plain', 'g'));
    expect(shoppingLineKey('Crème fraîche', 'g')).toBe('g:creme fraiche');
    expect(shoppingLineKey('Milk', 'g')).not.toBe(shoppingLineKey('Milk', 'none'));
    expect(shoppingLineKey('y'.repeat(300), 'g').length).toBeLessThanOrEqual(140);
  });
});

describe('formatShoppingAmount', () => {
  it('rounds up for shopping and switches to kg / l', () => {
    expect(formatShoppingAmount(537.5, 'g')).toBe('540 g');
    expect(formatShoppingAmount(32.2, 'g')).toBe('33 g');
    expect(formatShoppingAmount(1350, 'g')).toBe('1.4 kg');
    expect(formatShoppingAmount(2000, 'g')).toBe('2 kg');
    expect(formatShoppingAmount(60, 'ml')).toBe('60 ml');
    expect(formatShoppingAmount(1500, 'ml')).toBe('1.5 l');
    expect(formatShoppingAmount(6, 'count')).toBe('6');
    expect(formatShoppingAmount(1.5, 'count')).toBe('1½');
    expect(formatShoppingAmount(null, 'none')).toBe('');
    expect(formatShoppingAmount(0, 'g')).toBe('');
  });
});

describe('shoppingFromText', () => {
  it('names up to two meals and the meal count', () => {
    expect(shoppingFromText({ meals: ['Chicken rice bowl'], mealCount: 3, unavailable: false })).toBe('Chicken rice bowl · 3 meals');
    expect(shoppingFromText({ meals: ['Salmon tray bake', 'Chicken rice bowl'], mealCount: 5, unavailable: false })).toBe('Salmon tray bake, Chicken rice bowl · 5 meals');
    expect(shoppingFromText({ meals: ['A', 'B', 'C'], mealCount: 1, unavailable: false })).toBe('A, B +1 more · 1 meal');
    expect(shoppingFromText({ meals: ['Salmon tray bake'], mealCount: 1, unavailable: true })).toBe('Ingredients not available');
  });
});

describe('weeks and summary', () => {
  it('shows this week Mon-Thu and next week from Friday on', () => {
    expect(shoppingWeek('2026-12-17')).toBe('2026-12-14');
    expect(shoppingWeek('2026-12-18')).toBe('2026-12-21');
    expect(shoppingWeek('2026-12-20')).toBe('2026-12-21');
    expect(shoppingWeek('2026-12-21')).toBe('2026-12-21');
  });

  it('labels the week', () => {
    expect(shoppingWeekLabel('2026-12-21')).toBe('Mon 21 to Sun 27 Dec');
    expect(shoppingWeekLabel('2026-12-28')).toBe('Mon 28 Dec to Sun 3 Jan');
  });

  it('counts items and what is still to buy', () => {
    expect(shoppingSummary(15, 10)).toBe('15 items · 10 still to buy');
    expect(shoppingSummary(1, 1)).toBe('1 item · 1 still to buy');
    expect(shoppingSummary(3, 0)).toBe('3 items · all bought');
    expect(shoppingSummary(0, 0)).toBe('No items yet');
  });
});

describe('shoppingListText', () => {
  it('puts to-buy first, then already have', () => {
    const text = shoppingListText('Plan list', 'Mon 21 to Sun 27 Dec', [
      { name: 'Bananas', amount: '6', checked: false },
      { name: 'Olive oil', amount: '60 ml', checked: true },
      { name: 'Chicken breast', amount: '540 g', checked: false },
      { name: 'Salt', amount: '', checked: false },
    ]);
    expect(text).toBe(
      'Shopping list: Plan list\nFor Mon 21 to Sun 27 Dec\n\nTo buy\n- Bananas, 6\n- Chicken breast, 540 g\n- Salt\n\nAlready have\n- Olive oil, 60 ml',
    );
  });

  it('leaves out empty sections and the week for own lists', () => {
    expect(shoppingListText('Weekend guests', null, [{ name: 'Wine', amount: '', checked: false }])).toBe('Shopping list: Weekend guests\n\nTo buy\n- Wine');
  });
});

describe('Add items sheet', () => {
  it('starts with the common items and de-duplicated recipe names, marking what is on the list', () => {
    const s = addItemsSuggestions('', ['Salmon fillet', 'Chicken breast', 'chicken breast', 'Milk', 'Greek yogurt'], ['Bananas']);
    expect(s.common.map((c) => c.name)).toEqual([...COMMON_SHOPPING_ITEMS]);
    expect(s.common.find((c) => c.name === 'Bananas')!.added).toBe(true);
    // Mockup v19 (MJ, 20 Dec): things already on the list stay in place, greyed with a tick.
    expect(s.common.filter((c) => c.added).map((c) => c.name)).toEqual(['Bananas']);
    expect(addItemsSuggestions('', ['Salmon fillet'], ['salmon fillet']).recipes).toEqual([{ name: 'Salmon fillet', key: 'none:salmon fillet', added: true }]);
    expect(s.recipes.map((c) => c.name)).toEqual(['Chicken breast', 'Greek yogurt', 'Salmon fillet']);
    expect(s.typed).toBeNull();
  });

  it('filters by the query and offers a typed name as its own chip', () => {
    const s = addItemsSuggestions('ban', ['Chicken breast'], []);
    expect(s.common.map((c) => c.name)).toEqual(['Bananas']);
    expect(s.recipes).toEqual([]);
    expect(s.typed).toEqual({ name: 'ban', key: 'none:ban', added: false });
    expect(addItemsSuggestions('  bananas ', [], []).typed).toBeNull();
  });

  it('keeps typed names the client picked as chips', () => {
    const s = addItemsSuggestions('', [], [], ['Oat milk']);
    expect(s.common[0]).toEqual({ name: 'Oat milk', key: 'none:oat milk', added: false });
  });
});

describe('newOwnItems', () => {
  it('trims, drops blanks and duplicates (also against the list) and caps at the room left', () => {
    expect(newOwnItems(['  Milk ', 'milk', '', 'Eggs', 'Bananas', 'Bread'], ['bananas'], 'L1', 198)).toEqual([
      { list_id: 'L1', source: 'own', name: 'Milk' },
      { list_id: 'L1', source: 'own', name: 'Eggs' },
    ]);
    expect(newOwnItems(['A', 'B', 'C'], [], 'L1', 199)).toHaveLength(1);
    expect(newOwnItems(['A'], [], 'L1', SHOPPING_LIMITS.items)).toEqual([]);
  });
});

describe('listNameProblem', () => {
  it('needs 1-40 characters', () => {
    expect(listNameProblem('  ')).toBe('Give the list a name.');
    expect(listNameProblem('x'.repeat(41))).toBe('Keep the name to 40 characters.');
    expect(listNameProblem(' Weekend guests ')).toBeNull();
  });
});

describe('liquids (ml)', () => {
  it('stays fast on a long run of "(" with no ")" (no quadratic backtracking)', () => {
    const t0 = performance.now();
    expect(shoppingIsLiquid('('.repeat(100_000), null)).toBe(false);
    expect(shoppingIsLiquid(`Olive oil ${'('.repeat(100_000)}`, null)).toBe(false);
    expect(performance.now() - t0).toBeLessThan(50);
  });

  it('ignores a bracketed note when reading the name', () => {
    expect(shoppingIsLiquid('Tuna (canned) in oil', null)).toBe(false);
    expect(shoppingIsLiquid('Olive oil (extra virgin)', null)).toBe(true);
    expect(shoppingIsLiquid('Milk (whole) powder', null)).toBe(false);
  });

  it('knows a liquid by its serving label first, then by its name', () => {
    expect(shoppingIsLiquid('Olive oil', null)).toBe(true);
    expect(shoppingIsLiquid('Semi-skimmed milk', '1 cup')).toBe(true);
    expect(shoppingIsLiquid('Orange juice', null)).toBe(true);
    expect(shoppingIsLiquid('Chicken stock', 'tbsp')).toBe(true);
    expect(shoppingIsLiquid('Oat drink', '250 ml')).toBe(true);
    expect(shoppingIsLiquid('Coconut water', null)).toBe(true);
    // A weight label wins: the coach weighed it.
    expect(shoppingIsLiquid('Olive oil', '100 g')).toBe(false);
    expect(shoppingIsLiquid('Milk powder', null)).toBe(false);
    expect(shoppingIsLiquid('Oil-packed tuna', null)).toBe(false);
    expect(shoppingIsLiquid('Broccoli', null)).toBe(false);
    expect(shoppingIsLiquid('Greek yogurt, plain', null)).toBe(false);
  });

  it('lists recipe liquids in ml (1 ml counted as 1 g) and shows them as ml or l', () => {
    const dressing: ShoppingRecipe = {
      totalGrams: 400,
      yieldServings: 2,
      ingredients: [{ name: 'Olive oil', grams: 30 }, { name: 'Milk', grams: 600, servingLabel: '1 cup' }, { name: 'Spinach', grams: 100 }],
    };
    const salad: ShoppingMeal = { kind: 'recipe', name: 'Salad', versionId: 'v', servings: 2 };
    const lines = mergeShoppingLines(planShoppingLines([[salad], [salad]], { v: dressing }, {}));
    expect(lines.map((l) => [l.name, l.unit, formatShoppingAmount(l.qty, l.unit)])).toEqual([
      ['Milk', 'ml', '1.2 l'],
      ['Olive oil', 'ml', '60 ml'],
      ['Spinach', 'g', '200 g'],
    ]);
    expect(lines[1]!.key).toBe('ml:olive oil');
  });

  it('lists planned liquid foods in ml too, merged with the same liquid from a recipe', () => {
    const porridge: ShoppingRecipe = { totalGrams: 400, yieldServings: 1, ingredients: [{ name: 'Milk', grams: 300 }, { name: 'Rolled oats', grams: 100 }] };
    const days: ShoppingMeal[][] = [
      [{ kind: 'food', name: 'Milk', grams: 200 }, { kind: 'food', name: 'Orange juice', grams: 250, servingLabel: 'ml' }, { kind: 'food', name: 'Olive oil', grams: 10, servingLabel: '100 g' }],
      [{ kind: 'recipe', name: 'Porridge', versionId: 'p', servings: 1 }],
    ];
    const lines = mergeShoppingLines(planShoppingLines(days, { p: porridge }, {}));
    expect(lines.map((l) => [l.name, l.unit, formatShoppingAmount(l.qty, l.unit), l.mealCount])).toEqual([
      ['Milk', 'ml', '500 ml', 2],
      ['Olive oil', 'g', '10 g', 1],
      ['Orange juice', 'ml', '250 ml', 1],
      ['Rolled oats', 'g', '100 g', 1],
    ]);
  });
});

describe('planShoppingLines after a recipe edit (PR 8b)', () => {
  const qty = (meal: ShoppingMeal, r: ShoppingRecipe) =>
    Object.fromEntries(planShoppingLines([[meal]], { v1: r }, {}).map((l) => [l.name, l.qty]));
  // Old version: 2 servings, 800 g, ingredients 400 + 400. 200 g planned = 0.5 serving.
  const planned: ShoppingMeal = { kind: 'recipe', name: 'Bake', versionId: 'v1', grams: 200 };
  const old: ShoppingRecipe = { totalGrams: 800, yieldServings: 2, ingredients: [{ name: 'Rice', grams: 400 }, { name: 'Beans', grams: 400 }] };

  it('a recipe never edited gives the same amounts as before', () => {
    expect(qty(planned, old)).toEqual({ Rice: 100, Beans: 100 });
    expect(qty(planned, { ...old, currentYieldServings: 2 })).toEqual({ Rice: 100, Beans: 100 });
  });
  it('edited from 2 to 4 servings with double ingredients: one meal stays the same', () => {
    const edited = { ...old, currentYieldServings: 4, ingredients: [{ name: 'Rice', grams: 800 }, { name: 'Beans', grams: 800 }] };
    expect(qty(planned, edited)).toEqual({ Rice: 100, Beans: 100 });
  });
  it('edited cooked weight only: amounts unchanged', () => {
    // The old version keeps its own total; a new cooked weight is not in it.
    expect(qty(planned, { ...old, currentYieldServings: 2 })).toEqual({ Rice: 100, Beans: 100 });
  });
  it('picks and swaps: their servings divide by the current yield', () => {
    const edited = { ...old, currentYieldServings: 4, ingredients: [{ name: 'Rice', grams: 800 }, { name: 'Beans', grams: 800 }] };
    expect(qty({ kind: 'recipe', name: 'Bake', versionId: 'v1', servings: 1 }, edited)).toEqual({ Rice: 200, Beans: 200 });
    expect(qty({ kind: 'recipe', name: 'Bake', versionId: 'v1', servings: 2 }, old)).toEqual({ Rice: 400, Beans: 400 });
  });
});

describe('shoppingServingsDivisor (same batch divided differently, or a scaled batch)', () => {
  const q = (meal: ShoppingMeal, r: ShoppingRecipe) =>
    Object.fromEntries(planShoppingLines([[meal]], { v1: r }, {}).map((l) => [l.name, Math.round(l.qty ?? -1)]));
  const g200: ShoppingMeal = { kind: 'recipe', name: 'Bake', versionId: 'v1', grams: 200 };
  const pick1: ShoppingMeal = { kind: 'recipe', name: 'Bake', versionId: 'v1', servings: 1 };
  const ing = (k: number) => [{ name: 'Rice', grams: 400 * k }, { name: 'Beans', grams: 400 * k }];
  // Old: makes 2, 800 g, 300 kcal a serving (600 a batch).
  const base = { totalGrams: 800, yieldServings: 2, plannedKcal: 300 };

  it('2 to 4, same ingredients: a quarter of the batch, 100 g of each', () => {
    const r = { ...base, currentYieldServings: 4, currentKcal: 150, ingredients: ing(1) };
    expect(q(g200, r)).toEqual({ Rice: 100, Beans: 100 });
    expect(q(pick1, r)).toEqual({ Rice: 200, Beans: 200 }); // 1 serving of the old 2: half the batch
  });
  it('2 to 4, doubled ingredients: 100 g', () => {
    const r = { ...base, currentYieldServings: 4, currentKcal: 300, ingredients: ing(2) };
    expect(q(g200, r)).toEqual({ Rice: 100, Beans: 100 });
    expect(q(pick1, r)).toEqual({ Rice: 200, Beans: 200 }); // 1 serving of the new 4: a quarter of 800
  });
  it('4 to 2, both ways', () => {
    const old = { totalGrams: 800, yieldServings: 4, plannedKcal: 150 };
    expect(q(g200, { ...old, currentYieldServings: 2, currentKcal: 300, ingredients: ing(1) })).toEqual({ Rice: 100, Beans: 100 });
    expect(q(g200, { ...old, currentYieldServings: 2, currentKcal: 150, ingredients: ing(0.5) })).toEqual({ Rice: 100, Beans: 100 }); // 1 serving of 2, 200 g each
  });
  it('2 to 4, doubled plus one small ingredient changed: still a scaled batch', () => {
    const r = { ...base, currentYieldServings: 4, currentKcal: 310, ingredients: ing(2) };
    expect(q(g200, r)).toEqual({ Rice: 100, Beans: 100 });
  });
  it('cooked weight only and ingredient only (yield unchanged): servings divided by the yield', () => {
    expect(q(g200, { ...base, currentYieldServings: 2, currentKcal: 300, ingredients: ing(1) })).toEqual({ Rice: 100, Beans: 100 });
    expect(q(g200, { ...base, currentYieldServings: 2, currentKcal: 450, ingredients: ing(1.5) })).toEqual({ Rice: 150, Beans: 150 });
  });
  it('zero batch calories, or no current version: the current yield', () => {
    const doubled = ing(2);
    expect(q(g200, { ...base, plannedKcal: 0, currentYieldServings: 4, currentKcal: 300, ingredients: doubled })).toEqual({ Rice: 100, Beans: 100 });
    expect(q(g200, { ...base, currentYieldServings: 4, currentKcal: 0, ingredients: ing(1) })).toEqual({ Rice: 50, Beans: 50 });
    expect(q(g200, { ...base, currentYieldServings: 4, ingredients: ing(1) })).toEqual({ Rice: 50, Beans: 50 });
  });
  it('a tick key has no amount in it, so ticks survive an edit', () => {
    const lines = (k: number) => mergeShoppingLines(planShoppingLines([[g200]], { v1: { ...base, currentYieldServings: 2, currentKcal: 300, ingredients: ing(k) } }, {}));
    expect(lines(1).map((l) => l.key)).toEqual(lines(3).map((l) => l.key));
  });
});
