import { describe, expect, it } from 'vitest';
import { customFoodPayload, defaultServing, emptyCustomFoodForm, fromPer100, parsePerAmount, perValueText, toPer100, toPer100Saved, type CustomFoodForm } from '../../src/nutrition/food-client';

const base = (f: Partial<CustomFoodForm> = {}): CustomFoodForm => ({ ...emptyCustomFoodForm(), name: 'Protein bar', kcal: '180', protein: '15', carbs: '18', fat: '6', ...f });
const fields = (f: Partial<CustomFoodForm>) => {
  const r = customFoodPayload(base(f), 'ws');
  return 'fields' in r ? r.fields : {};
};

describe('Create a food: values per [n] g or ml', () => {
  it('starts at 100 g with empty numbers', () => {
    const e = emptyCustomFoodForm();
    expect(e.per).toBe('100');
    expect(e.perUnit).toBe('g');
    expect([e.kcal, e.protein, e.carbs, e.fat, e.sugar, e.addedSugar, e.fiber, e.satFat, e.sodium].every((v) => v === '')).toBe(true);
  });

  it('reads the amount: 1 to 5000, two decimals at most', () => {
    expect(parsePerAmount('40')).toBe(40);
    expect(parsePerAmount(' 32,5 ')).toBe(32.5);
    expect(parsePerAmount('12.345')).toBe(12.35);
    for (const bad of ['', '0', '0.5', '5001', 'abc', '-4']) expect(parsePerAmount(bad), bad).toBeNull();
  });

  it('converts to and from per 100, rounded to 2 decimals', () => {
    expect(toPer100(15, 40)).toBe(37.5);
    expect(toPer100(10, 30)).toBe(33.33);
    expect(toPer100(400, 100)).toBe(400);
    expect(fromPer100(37.5, 40)).toBe(15);
    expect(fromPer100(33.33, 30)).toBe(10);
  });

  it('makes the amount the default serving, "1 serving (40 g)"; none at exactly 100 g (the 100 g choice is already there)', () => {
    expect(defaultServing(40, 'g')).toEqual({ label: '1 serving (40 g)', grams: 40 });
    expect(defaultServing(250, 'ml')).toEqual({ label: '1 serving (250 ml)', grams: 250 });
    expect(defaultServing(32.5, 'g')).toEqual({ label: '1 serving (32.5 g)', grams: 32.5 });
    expect(defaultServing(100, 'g')).toBeNull();
    expect(defaultServing(100, 'ml')).toEqual({ label: '1 serving (100 ml)', grams: 100 });
    // An older food's name stays only while the amount and unit are the ones it was saved for.
    expect(defaultServing(40, 'g', { label: ' 1 bar ', grams: 40 })).toEqual({ label: '1 bar', grams: 40 });
    expect(defaultServing(100, 'g', { label: '1 bar', grams: 40 })).toBeNull();
    expect(defaultServing(50, 'g', { label: '1 bar', grams: 40 })).toEqual({ label: '1 serving (50 g)', grams: 50 });
    expect(defaultServing(40, 'ml', { label: '1 bar', grams: 40 })).toEqual({ label: '1 serving (40 ml)', grams: 40 });
  });

  it('never saves an old "1 bar" name for a new amount (a later log would be 2.5x)', () => {
    const r = customFoodPayload(base({ per: '100', servingLabel: '1 bar', servingFor: '40' }), 'ws');
    expect(r).toMatchObject({ food: { kcal: 180 } });
    expect('servings' in (r as { food: object }).food).toBe(false);
    expect(customFoodPayload(base({ per: '40', servingLabel: '1 bar', servingFor: '40' }), 'ws')).toMatchObject({ food: { servings: [{ label: '1 bar', grams: 40 }] } });
  });

  it('allows rounding in the macro sum (2.33 + 2.33 + 2.34 g in 7 g)', () => {
    expect(customFoodPayload(base({ per: '7', protein: '2.33', carbs: '2.33', fat: '2.34', kcal: '40' }), 'ws')).toHaveProperty('food');
    expect(customFoodPayload(base({ per: '7', protein: '2.4', carbs: '2.33', fat: '2.34', kcal: '40' }), 'ws')).toHaveProperty('errors');
  });

  it('shows a saved value with the fewest decimals that save back to the same number', () => {
    // The server keeps kcal and sodium to 1 decimal, the rest to 2.
    expect(perValueText(toPer100Saved('kcal', 110, 30), 30, 'kcal')).toBe('110');
    expect(perValueText(toPer100Saved('kcal', 157, 30), 30, 'kcal')).toBe('157');
    expect(perValueText(toPer100Saved('protein', 0.7, 330), 330, 'protein')).toBe('0.7');
    expect(perValueText(toPer100Saved('sodium', 45, 30), 30, 'sodium')).toBe('45');
    expect(perValueText(37.5, 40, 'protein')).toBe('15');
    expect(perValueText(33.33, 100, 'carbs')).toBe('33.33');
  });

  it('saves per 100 g, with the typed amount as the serving', () => {
    const r = customFoodPayload(base({ per: '40', sugar: '8', addedSugar: '4', sodium: '120' }), 'ws');
    expect(r).toEqual({
      food: { workspace_id: 'ws', name: 'Protein bar', kcal: 450, protein: 37.5, carbs: 45, fat: 15, sugar: 20, sodium: 300, micros: { addedSugar: 10 }, servings: [{ label: '1 serving (40 g)', grams: 40 }] },
    });
  });

  it('keeps per-100 values as typed at 100 g, with no extra serving', () => {
    const r = customFoodPayload(base({ kcal: '400', protein: '10', carbs: '60', fat: '12' }), 'ws');
    expect(r).toEqual({ food: { workspace_id: 'ws', name: 'Protein bar', kcal: 400, protein: 10, carbs: 60, fat: 12 } });
  });

  it('saves a drink per 100 ml (1 ml counted as 1 g)', () => {
    const r = customFoodPayload(base({ per: '250', perUnit: 'ml', kcal: '110', protein: '8', carbs: '12', fat: '3' }), 'ws');
    expect(r).toMatchObject({ food: { kcal: 44, protein: 3.2, carbs: 4.8, fat: 1.2, servings: [{ label: '1 serving (250 ml)', grams: 250 }] } });
  });

  it('puts a short message under each empty required field', () => {
    const f = fields({ name: ' ', kcal: '', protein: '', carbs: '', fat: '' });
    expect(f.name).toBe('Give the food a name.');
    for (const k of ['kcal', 'protein', 'carbs', 'fat'] as const) expect(f[k]).toBe('Needed (0 is fine).');
    expect(f.sugar).toBeUndefined();
  });

  it('flags a bad amount under the amount box', () => {
    expect(fields({ per: '' }).per).toBe('Type an amount from 1 to 5000.');
    expect(fields({ per: '0' }).per).toBe('Type an amount from 1 to 5000.');
  });

  it('checks the limits per 100 g, so a small amount cannot slip past them', () => {
    // 500 kcal in 40 g is 1250 kcal per 100 g.
    expect(fields({ per: '40', kcal: '500' }).kcal).toBe('That is more than 1000 kcal per 100 g. Check it and the amount above.');
    expect(fields({ kcal: 'abc' }).kcal).toBe('Type a number, like 12.5.');
    expect(fields({ per: '250', perUnit: 'ml', sodium: '200000' }).sodium).toBe('That is more than 40000 mg per 100 ml. Check it and the amount above.');
  });

  it('protein, carbs and fat over the amount: the whole-food message, and the three fields are marked so it is seen where it was typed', () => {
    const r = customFoodPayload(base({ per: '40', protein: '20', carbs: '20', fat: '10' }), 'ws');
    const here = 'Together with the other two, this is more than the amount (40 g).';
    expect(r).toEqual({
      errors: ['Protein, carbs and fat together cannot weigh more than the amount they are for.'],
      fields: { protein: here, carbs: here, fat: here },
    });
  });

  it('at the untouched 100 g the message says what to change, since the client never typed 100', () => {
    const r = customFoodPayload(base({ protein: '60', carbs: '40', fat: '20' }), 'ws');
    const msg = 'fields' in r ? r.fields.protein : '';
    expect(msg).toContain('If these numbers are for one serving, set "Values per" to its weight.');
    const typed = customFoodPayload(base({ per: '40', protein: '20', carbs: '20', fat: '10' }), 'ws');
    expect('fields' in typed && typed.fields.protein).not.toContain('one serving');
  });

  it('a field already refused for its own reason keeps that message', () => {
    const r = customFoodPayload(base({ per: '40', protein: '20', carbs: 'abc', fat: '30' }), 'ws');
    expect('fields' in r && r.fields.carbs).toBe('Type a number, like 12.5.');
  });
});
