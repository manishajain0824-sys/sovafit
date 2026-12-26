import { describe, expect, it } from 'vitest';
import {
  calorieWarning,
  customFoodPayload,
  naturalSugar,
  parseNutrient,
  emptyCustomFoodForm,
  foodErrorMessage,
  foodRemoveErrorMessage,
  foodLoadErrorMessage,
  foodFromVersionRow,
  parseAmount,
  parseOpenedFood,
  parseSearchHits,
  pickTargetMeal,
  stepAmount,
  AMOUNT_STEP,
} from '../../src/nutrition/food-client';
import { microRows, scaleNutrients } from '../../src/nutrition/food-nutrients';

const V = '11111111-1111-4111-8111-111111111111';

describe('parseSearchHits', () => {
  it('keeps usable hits and skips the rest', () => {
    const hits = parseSearchHits({ hits: [{ fdc_id: 123, name: ' Oats ', brand: '', kcal: 380, protein: 13, carbs: 67, fat: 7 }, { fdc_id: 'x', name: 'Bad' }, { fdc_id: 5, name: '' }, null] });
    expect(hits).toEqual([{ fdcId: '123', name: 'Oats', brand: null, kcal: 380, protein: 13, carbs: 67, fat: 7 }]);
  });
  it('is empty for anything else', () => {
    expect(parseSearchHits(null)).toEqual([]);
    expect(parseSearchHits({ hits: 'no' })).toEqual([]);
  });
});

describe('parseOpenedFood', () => {
  const body = { food: { source: 'usda', source_id: '1', version_id: V, snapshot: { name: 'Oats', brand: null, per100g: { kcal: 380, protein: 13, carbs: 67, fat: 7, fiber: 10, micros: { iron: 4, bad: 'x' } }, servings: [{ label: '1 cup', grams: 80 }, { label: '', grams: 3 }] } } };
  it('reads a food', () => {
    const f = parseOpenedFood(body);
    expect(f?.versionId).toBe(V);
    expect(f?.snapshot.per100g.micros).toEqual({ iron: 4 });
    expect(f?.snapshot.servings).toEqual([{ label: '1 cup', grams: 80 }]);
  });
  it('keeps a number the source does not know as unknown, and a given 0 as 0', () => {
    const per100g = { kcal: 380, protein: 13, carbs: 67, fat: 7, fiber: 0, sugar: null, satFat: null, micros: {} };
    const f = parseOpenedFood({ food: { ...body.food, snapshot: { ...body.food.snapshot, per100g } } });
    expect(f?.snapshot.per100g).toMatchObject({ fiber: 0, sugar: 0, satFat: 0, sodium: 0, unknown: ['sugar', 'satFat', 'sodium'] });
  });
  it('refuses a missing version id or snapshot', () => {
    expect(parseOpenedFood({ food: { ...body.food, version_id: 'nope' } })).toBeNull();
    expect(parseOpenedFood({ food: { version_id: V } })).toBeNull();
    expect(parseOpenedFood(undefined)).toBeNull();
  });
});

describe('foodFromVersionRow', () => {
  it('shows a blank column value as unknown, also after scaling, and keeps a real 0', () => {
    const food = foodFromVersionRow(
      { id: V, food_id: V, name: 'Shake', brand: null, kcal: 100, protein_g: 1, carbs_g: 1, fat_g: 1, fiber_g: null, sugar_g: 0, sat_fat_g: null, sodium_mg: null, micros: {}, servings: [] },
      'custom',
    );
    const rows = microRows(scaleNutrients(food.snapshot.per100g, 50), true);
    expect(rows.slice(0, 4).map((r) => r.known)).toEqual([false, true, false, false]);
  });

  it('maps columns, numeric strings and kind', () => {
    const f = foodFromVersionRow({ id: V, food_id: 'f', name: 'Mine', brand: null, kcal: '100.5', protein_g: 1, carbs_g: 2, fat_g: 3, fiber_g: 4, sugar_g: 5, sat_fat_g: 6, sodium_mg: 7, micros: { iron: 1 }, servings: [{ label: 'bar', grams: 40 }] }, 'custom');
    expect(f.snapshot.per100g.kcal).toBe(100.5);
    expect(f.snapshot.per100g.satFat).toBe(6);
    expect(f.foodId).toBe('f');
    expect(f.source).toBe('custom');
  });
});

describe('amount', () => {
  it('steps by a half and stays in range', () => {
    expect(AMOUNT_STEP).toBe(0.5);
    expect(stepAmount(1, 1)).toBe(1.5);
    expect(stepAmount(1, -1)).toBe(0.5);
    expect(stepAmount(10000, 1)).toBe(10000);
    expect(stepAmount(9999.75, 1)).toBe(10000);
    expect(stepAmount(10000, -1)).toBe(9999.5);
    expect(stepAmount(NaN, 1)).toBe(0.5);
    expect(stepAmount(0, 1)).toBe(0.5);
    expect(stepAmount(NaN, -1)).toBe(0.5);
  });
  it('from between halves goes to the next half that way, not a whole step', () => {
    expect(stepAmount(2.25, 1)).toBe(2.5);
    expect(stepAmount(2.25, -1)).toBe(2);
    expect(stepAmount(1.75, 1)).toBe(2);
    expect(stepAmount(1.75, -1)).toBe(1.5);
    expect(stepAmount(0.75, -1)).toBe(0.5);
    expect(stepAmount(2.1, 1)).toBe(2.5);
    expect(stepAmount(2.1, -1)).toBe(2);
    expect(stepAmount(0.3, 1)).toBe(0.5);
  });
  it('the buttons stop at a half, and - never raises a smaller typed amount', () => {
    expect(stepAmount(0.5, -1)).toBe(0.5);
    expect(stepAmount(0.25, -1)).toBe(0.25);
    expect(stepAmount(0.1, -1)).toBe(0.1);
    expect(stepAmount(0.25, 1)).toBe(0.5);
  });
  it('typed quarters are still amounts', () => {
    expect(parseAmount('0.25')).toBe(0.25);
    expect(parseAmount('1.75')).toBe(1.75);
  });
  it('parses typed amounts', () => {
    expect(parseAmount('1,5')).toBe(1.5);
    expect(parseAmount('0')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
    expect(parseAmount('20000')).toBeNull();
  });
});

describe('meal choice', () => {
  const type = (t: string) => (t < '11' ? 'Breakfast' : 'Lunch');
  const meals = [{ id: 'a', eatenAt: '08', hasItems: false }, { id: 'b', eatenAt: '09', hasItems: true }];
  it('reuses only a meal that already has items', () => {
    expect(pickTargetMeal('Breakfast', meals, type)?.id).toBe('b');
    expect(pickTargetMeal('Lunch', meals, type)).toBeNull();
  });
});

describe('customFoodPayload', () => {
  const ok = { ...emptyCustomFoodForm(), name: ' Bar ', kcal: '160', protein: '4', carbs: '20', fat: '6', per: '40' };
  it('builds the payload', () => {
    const r = customFoodPayload(ok, 'ws');
    expect(r).toEqual({ food: { workspace_id: 'ws', name: 'Bar', kcal: 400, protein: 10, carbs: 50, fat: 15, servings: [{ label: '1 serving (40 g)', grams: 40 }] } });
  });
  it('adds the id when editing', () => {
    expect(customFoodPayload(ok, 'ws', 'fid')).toMatchObject({ food: { id: 'fid' } });
  });
  it('lists problems', () => {
    const r = customFoodPayload({ ...emptyCustomFoodForm(), carbs: '120', protein: '-1' }, 'ws');
    expect('fields' in r && r.fields).toEqual({
      name: 'Give the food a name.',
      kcal: 'Needed (0 is fine).',
      protein: 'Type a number, like 12.5.',
      carbs: 'That is more than 100 g per 100 g. Check it and the amount above.',
      fat: 'Needed (0 is fine).',
    });
  });
  it('refuses more than 100 g of macros in 100 g', () => {
    const r = customFoodPayload({ ...ok, protein: '50', carbs: '50', fat: '50' }, 'ws');
    expect('errors' in r).toBe(true);
  });
});

describe('foodErrorMessage', () => {
  it('speaks plainly', () => {
    expect(foodErrorMessage('54000')).toMatch(/30 foods/);
    // Remove on a list row at the 1,000-marker cap says nothing about meals.
    expect(foodRemoveErrorMessage('54000')).toBe(foodErrorMessage(null));
    expect(foodRemoveErrorMessage('PT429')).toBe(foodErrorMessage('PT429'));
    expect(foodRemoveErrorMessage(null, true)).toBe(foodErrorMessage(null, true));
    expect(foodErrorMessage('PT429')).toMatch(/Too many/);
    expect(foodErrorMessage('x', true)).toMatch(/No signal/);
    expect(foodErrorMessage(undefined)).toMatch(/try again/);
  });
});

describe('foodLoadErrorMessage', () => {
  it('says "Couldn\'t load that food" for anything that is not a known load problem, never "save"', () => {
    for (const c of [undefined, null, 'x', '504', '42501', '54000', '22023', '23514', '23505']) {
      expect(foodLoadErrorMessage(c)).toBe("Couldn't load that food. Try again.");
    }
  });
  it('keeps the words for no signal, busy, unavailable and not found', () => {
    expect(foodLoadErrorMessage('x', true)).toBe(foodErrorMessage('x', true));
    expect(foodLoadErrorMessage('PT429')).toMatch(/Too many/);
    expect(foodLoadErrorMessage('502')).toMatch(/not available/);
    expect(foodLoadErrorMessage('not_found')).toBe('Food not found.');
  });
});

describe('serving and empty-meal rules', () => {
  it('refuses an amount under 1 g and a kept serving name over 40 characters', () => {
    const base = { ...emptyCustomFoodForm(), name: 'x', kcal: '1', protein: '0', carbs: '0', fat: '0' };
    expect(customFoodPayload({ ...base, per: '0.5' }, 'ws')).toMatchObject({ fields: { per: 'Type an amount from 1 to 5000.' } });
    expect(customFoodPayload({ ...base, servingLabel: 'x'.repeat(41), servingFor: '100' }, 'ws')).toMatchObject({ fields: { per: 'Keep the serving name to 40 characters.' } });
  });
  it('reuses an empty leftover meal but not a photo or typed meal', () => {
    const type = () => 'Lunch';
    expect(pickTargetMeal('Lunch', [{ id: 'e', eatenAt: 'x', hasItems: false, empty: true }], type)?.id).toBe('e');
    expect(pickTargetMeal('Lunch', [{ id: 'p', eatenAt: 'x', hasItems: false, empty: false }], type)).toBeNull();
  });

  it('goes by the meal\'s own type when it has one (a Lunch eaten at 10:40 is still Lunch)', () => {
    const byTime = () => 'Breakfast';
    const meals = [{ id: 'l', eatenAt: 'x', hasItems: true, mealType: 'lunch' }];
    expect(pickTargetMeal('Lunch', meals, byTime)?.id).toBe('l');
    expect(pickTargetMeal('Breakfast', meals, byTime)).toBeNull();
  });
});

describe('Create a food: strict numbers and parts of a whole', () => {
  const base = { ...emptyCustomFoodForm(), name: 'Bar', kcal: '400', protein: '10', carbs: '50', fat: '15' };
  const errs = (f: Partial<typeof base>) => {
    const r = customFoodPayload({ ...base, ...f }, 'ws');
    return 'errors' in r ? [...r.errors, ...Object.entries(r.fields).map(([k, m]) => `${k}: ${m}`)].join(' | ') : '';
  };

  it('reads only plain decimals', () => {
    expect(parseNutrient('12.5')).toBe(12.5);
    expect(parseNutrient(' 12,5 ')).toBe(12.5);
    expect(parseNutrient('0')).toBe(0);
    expect(parseNutrient('.5')).toBe(0.5);
    for (const bad of ['', 'abc', '1e3', '0x10', '1,234,5', '-1', 'Infinity', '1 2', '5g']) expect(parseNutrient(bad), bad).toBeNull();
  });
  it('reads a comma the way it was meant: thousands or decimal', () => {
    expect(parseNutrient('1,200')).toBe(1200);
    expect(parseNutrient('0,125')).toBe(0.125);
    expect(parseNutrient('1,000.5')).toBe(1000.5);
    expect(parseNutrient('80,5')).toBe(80.5);
  });
  it('sodium typed as 1,200 mg is 1200, not 1.2', () => {
    const r = customFoodPayload({ ...base, sodium: '1,200' }, 'ws');
    expect(r).toMatchObject({ food: { sodium: 1200 } });
  });
  it('amounts and recipe numbers use the same strict reader', () => {
    expect(parseAmount('1,200')).toBe(1200);
    expect(parseAmount('0,125')).toBe(0.13);
    for (const bad of ['1e2', '0x10', 'Infinity', '-2']) expect(parseAmount(bad), bad).toBeNull();
  });
  it('refuses scientific, hex and thousands separators in a field', () => {
    expect(errs({ fiber: '1e1' })).toBe('fiber: Type a number, like 12.5.');
    expect(errs({ protein: '0x10' })).toBe('protein: Type a number, like 12.5.');
  });
  it('saturated fat above fat is a hard error', () => {
    expect(errs({ satFat: '16' })).toMatch(/Saturated fat cannot be more than total fat/);
    expect(errs({ satFat: '15' })).toBe('');
  });
  it('total sugars above carbs is a hard error', () => {
    expect(errs({ sugar: '51' })).toMatch(/Total sugars cannot be more than carbs/);
    expect(errs({ sugar: '50' })).toBe('');
  });
  it('added sugars: stored in micros, never above total sugars (or carbs if sugars blank)', () => {
    const r = customFoodPayload({ ...base, sugar: '20', addedSugar: '12' }, 'ws');
    expect(r).toMatchObject({ food: { sugar: 20, micros: { addedSugar: 12 } } });
    expect(errs({ sugar: '20', addedSugar: '21' })).toMatch(/Added sugars cannot be more than total sugars/);
    expect(errs({ addedSugar: '51' })).toMatch(/Added sugars cannot be more than carbs/);
    expect(errs({ addedSugar: 'x' })).toBe('addedSugar: Type a number, like 12.5.');
    const none = customFoodPayload(base, 'ws');
    expect('food' in none && 'micros' in none.food).toBe(false);
  });
  it('has no rule tying sugar plus fiber to carbs', () => {
    expect(errs({ sugar: '40', fiber: '40' })).toBe('');
  });
  it('a calorie mismatch is only a warning, never an error', () => {
    const off = { kcal: '900', protein: '10', carbs: '50', fat: '15' };
    expect(calorieWarning(off)).toMatch(/Calories look off/);
    expect(errs(off)).toBe('');
    expect(calorieWarning({ kcal: '375', protein: '10', carbs: '50', fat: '15' })).toBeNull(); // 4*10+4*50+9*15=375
    expect(calorieWarning({ kcal: '', protein: '10', carbs: '50', fat: '15' })).toBeNull();
    expect(calorieWarning({ kcal: '20', protein: '0', carbs: '0', fat: '0' })).toBeNull(); // within the 25 kcal slack
  });
  it('natural sugar is total minus added', () => {
    expect(naturalSugar({ sugar: '20', addedSugar: '12' })).toBe(8);
    expect(naturalSugar({ sugar: '20', addedSugar: '' })).toBeNull();
    expect(naturalSugar({ sugar: '5', addedSugar: '12' })).toBeNull();
  });
});
