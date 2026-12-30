import { describe, expect, it } from 'vitest';
import { emptyNutrients } from '../src/nutrition/food-nutrients';
import { RECIPE_SEARCH_PAGE, foodNameParts, ingredientKcal, ingredientsKcal, lineForHit, parseRecipeFoodRows, unitText, newUsdaHits, parseRecipeFoodNames, recipeHitFromUsda } from '../src/nutrition/recipe-food-search';

const row = {
  grp: 'everyday', pos: 1, food_id: 'f1', version_id: 'v1', kind: 'ref', name: 'Squash, summer, zucchini, raw',
  short_name: 'Zucchini', detail: 'raw, with skin', brand: null, source_id: 'usda:169291', kcal: '17', protein_g: 1.2,
  carbs_g: 3.1, fat_g: 0.3, fiber_g: 1, servings: [{ label: '1 medium', grams: 196 }], default_serving: '1 medium', more_total: null,
};

describe('parseRecipeFoodRows', () => {
  it('keeps the order, group, short name and per-100 g numbers', () => {
    const [hit] = parseRecipeFoodRows([row]);
    expect(hit).toMatchObject({ group: 'everyday', shortName: 'Zucchini', detail: 'raw, with skin', defaultServing: '1 medium', moreTotal: null });
    expect(hit!.food).toMatchObject({ versionId: 'v1', source: 'ref', foodId: null });
    expect(hit!.food.snapshot.name).toBe('Squash, summer, zucchini, raw');
    expect(hit!.food.snapshot.per100g.kcal).toBe(17);
    // Not in the search answer: not known, never a silent 0.
    expect(hit!.food.snapshot.per100g.unknown).toEqual(['sugar', 'satFat', 'sodium']);
  });
  it('reads more_total and custom foods, and skips unusable rows', () => {
    const hits = parseRecipeFoodRows([{ ...row, grp: 'more', more_total: 24, kind: 'custom', detail: null }, { ...row, grp: 'junk' }, { ...row, version_id: null }, null]);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ group: 'more', moreTotal: 24, detail: null });
    expect(hits[0]!.food.foodId).toBe('f1');
    expect(parseRecipeFoodRows(null)).toEqual([]);
  });
  it('asks for 20 at a time', () => expect(RECIPE_SEARCH_PAGE).toBe(20));
});

describe('lineForHit', () => {
  it('starts on 1 of the natural serving when the food has one', () => {
    expect(lineForHit(parseRecipeFoodRows([row])[0]!)).toMatchObject({ foodVersionId: 'v1', servingLabel: '1 medium', quantity: 1 });
  });
  it('else 100 grams', () => {
    for (const default_serving of [null, 'not a serving']) {
      expect(lineForHit(parseRecipeFoodRows([{ ...row, default_serving }])[0]!)).toMatchObject({ servingLabel: 'g', quantity: 100 });
    }
  });
});

describe('foodNameParts', () => {
  it('splits a reference name at its first comma', () => {
    expect(foodNameParts({ name: 'Onions, raw, red', brand: null, source: 'ref' })).toEqual({ shortName: 'Onions', detail: 'raw, red' });
    expect(foodNameParts({ name: 'Tofu', brand: null, source: 'usda' })).toEqual({ shortName: 'Tofu', detail: null });
  });
  it("keeps a coach's own name whole, with its brand", () => {
    expect(foodNameParts({ name: 'Rice, my way', brand: 'Home', source: 'custom' })).toEqual({ shortName: 'Rice, my way', detail: 'Home' });
  });
});

describe('unitText', () => {
  it('drops the leading 1 and the bracketed note', () => {
    expect(unitText('1 medium', 1)).toBe('medium');
    expect(unitText('1 medium (7" long)', 2)).toBe('medium');
    expect(unitText('g', 250)).toBe('g');
    expect(unitText('100 g', 2)).toBe('100 g');
    expect(unitText('1 cup', 2)).toBe('cup');
    expect(unitText('3 oz', 2)).toBe('3 oz');
  });
  it('says more than one of a countable thing in the plural', () => {
    expect(unitText('1 clove', 3)).toBe('cloves');
    expect(unitText('1 clove', 0.5)).toBe('clove');
    expect(unitText('1 slice', 2)).toBe('slices');
    expect(unitText('1 patty', 2)).toBe('patties');
  });
});

describe('ingredient numbers', () => {
  const line = lineForHit(parseRecipeFoodRows([row])[0]!);
  it('works out one line and the whole list', () => {
    expect(Math.round(ingredientKcal(line))).toBe(33);
    expect(Math.round(ingredientsKcal([line, { ...line, quantity: 2 }]))).toBe(100);
    expect(ingredientsKcal([])).toBe(0);
  });
});

describe('saved names and live USDA rows', () => {
  it('reads recipe_food_names rows by version id', () => {
    expect(parseRecipeFoodNames([{ version_id: 'v1', short_name: 'Zucchini', detail: 'raw' }, { version_id: 'v2', short_name: 'My rice', detail: null }, { short_name: 'no id' }, null])).toEqual({
      v1: { shortName: 'Zucchini', detail: 'raw' },
      v2: { shortName: 'My rice', detail: null },
    });
    expect(parseRecipeFoodNames(null)).toEqual({});
  });

  const usda = (fdcId: string, name: string, brand: string | null = null) => ({ fdcId, name, brand, kcal: 100, protein: 1, carbs: 2, fat: 3 });

  it('drops USDA results the local rows already show, and repeats', () => {
    const local = parseRecipeFoodRows([{ grp: 'everyday', version_id: 'v1', food_id: 'f1', kind: 'ref', name: 'Zucchini, raw', kcal: 17 }]);
    expect(newUsdaHits([usda('1', 'ZUCCHINI, RAW'), usda('2', 'Zucchini chips', 'Acme'), usda('2', 'Zucchini chips', 'Acme')], local).map((h) => h.fdcId)).toEqual(['2']);
  });

  it('turns an opened USDA food into a "more" row: short name, detail, 1 of its first serving', () => {
    const food = { versionId: 'v9', source: 'usda' as const, attribution: null, foodId: null, snapshot: { name: 'Yogurt, Greek, plain', brand: 'Acme', source: 'usda' as const, per100g: emptyNutrients(), servings: [{ label: '1 cup', grams: 170 }] } };
    const hit = recipeHitFromUsda(food);
    expect(hit).toMatchObject({ group: 'more', shortName: 'Yogurt', detail: 'Greek, plain' });
    expect(lineForHit(hit)).toMatchObject({ servingLabel: '1 cup', quantity: 1 });
    expect(lineForHit(recipeHitFromUsda({ ...food, snapshot: { ...food.snapshot, servings: [] } }))).toMatchObject({ servingLabel: 'g', quantity: 100 });
  });
});
