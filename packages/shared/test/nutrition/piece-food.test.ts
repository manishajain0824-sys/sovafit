import { describe, expect, it } from 'vitest';
import { customFoodPayload, emptyCustomFoodForm, foodFromVersionRow, type CustomFoodForm } from '../../src/nutrition/food-client';
import { customFoodFormFrom } from '../../src/nutrition/barcode-foods';
import { numbersHeading, pieceCheckLine, switchFoodMode } from '../../src/nutrition/piece-food';
import { pieceFromServing, pieceWord, pieceWordProblem } from '../../src/nutrition/piece-word';
import { amountLabel } from '../../src/food/recent-foods';

const bar = (f: Partial<CustomFoodForm> = {}): CustomFoodForm => ({ ...emptyCustomFoodForm(), name: 'Granola bar', kcal: '200', protein: '5', carbs: '17', fat: '12', mode: 'piece', piece: 'bar', weight: '40', ...f });
const saved = (f: Partial<CustomFoodForm> = {}) => {
  const r = customFoodPayload(bar(f), 'ws');
  if (!('food' in r)) throw new Error(JSON.stringify(r));
  return r.food;
};
const refused = (f: Partial<CustomFoodForm>) => {
  const r = customFoodPayload(bar(f), 'ws');
  if ('food' in r) throw new Error('expected a refusal');
  return r;
};
const reopen = (food: Record<string, unknown>) =>
  customFoodFormFrom(
    foodFromVersionRow(
      { id: 'v', food_id: 'f', name: String(food.name), brand: null, kcal: food.kcal as number, protein_g: food.protein as number, carbs_g: food.carbs as number, fat_g: food.fat as number, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, micros: {}, servings: food.servings },
      'custom',
    ),
  );

describe('Create a food as 1 piece: saving', () => {
  it('a new form is in the amount mode, with no weight', () => {
    expect(emptyCustomFoodForm()).toMatchObject({ mode: 'amount', piece: 'piece', ownWord: '', weight: '' });
  });
  it('saves per 100 g with the piece and its weight as the serving, which lists as "1 bar (40 g)"', () => {
    expect(saved()).toMatchObject({ kcal: 500, protein: 12.5, carbs: 42.5, fat: 30, servings: [{ label: 'bar (40 g)', grams: 40 }] });
    expect(amountLabel({ servingLabel: 'bar (40 g)', quantity: 1 })).toBe('1 bar (40 g)');
  });
  it('a 100 g piece still gets its own serving', () => {
    expect(saved({ weight: '100' }).servings).toEqual([{ label: 'bar (100 g)', grams: 100 }]);
  });
  it('uses the own word, and "piece" when that box is empty', () => {
    expect(saved({ piece: 'own', ownWord: ' katori ', weight: '150' }).servings).toEqual([{ label: 'katori (150 g)', grams: 150 }]);
    expect(saved({ piece: 'own', ownWord: ' ' }).servings).toEqual([{ label: 'piece (40 g)', grams: 40 }]);
  });
  it('refuses an own word that would read wrong later', () => {
    for (const bad of ['2 slices', 'g', 'ML', 'gram', 'oz', 'half (big)', 'x'.repeat(26)]) expect(refused({ piece: 'own', ownWord: bad }).fields.ownWord, bad).toBeTruthy();
    expect(pieceWordProblem('x'.repeat(25))).toBeNull();
    // A bad word left in the box does not matter once a ready-made one is chosen.
    expect(saved({ piece: 'slice', ownWord: '2 slices' }).servings).toEqual([{ label: 'slice (40 g)', grams: 40 }]);
  });
  it('a very long own word is one problem, not a second one on a box that is not shown', () => {
    expect(Object.keys(refused({ piece: 'own', ownWord: 'x'.repeat(60) }).fields)).toEqual(['ownWord']);
  });
  it('needs the weight, by name', () => {
    expect(refused({ weight: '' }).fields).toEqual({ weight: 'Enter the weight of 1 bar in grams.' });
    for (const w of ['0', '-4', 'abc', '5001']) expect(refused({ weight: w }).fields.weight, w).toBe('Type a weight from 1 to 5000 g.');
  });
  it('talks about the piece, not "per 100 g", when protein, carbs and fat outweigh it', () => {
    const r = refused({ weight: '20' });
    expect(r.errors).toEqual(['Protein, carbs and fat weigh more than 1 bar (20 g). Check the weight.']);
    expect(r.fields.protein).toBe('Together with the other two, this is more than 1 bar (20 g).');
  });
  it('a number over the limit points at the weight', () => {
    expect(refused({ kcal: '500' }).fields.kcal).toBe('That is more than 1000 kcal per 100 g. Check it and the weight of 1 bar.');
  });
});

describe('Create a food as 1 piece: switching', () => {
  const amount = (f: Partial<CustomFoodForm>) => bar({ mode: 'amount', weight: '', ...f });
  it('never changes a typed number', () => {
    const f = switchFoodMode(amount({ per: '40' }), 'piece');
    expect([f.kcal, f.protein, f.carbs, f.fat]).toEqual(['200', '5', '17', '12']);
  });
  it('a typed amount becomes the weight; the untouched 100 does not', () => {
    expect(switchFoodMode(amount({ per: '40' }), 'piece')).toMatchObject({ mode: 'piece', weight: '40' });
    expect(switchFoodMode(amount({ per: '100' }), 'piece')).toMatchObject({ mode: 'piece', weight: '' });
    expect(switchFoodMode(amount({ per: '330', perUnit: 'ml' }), 'piece').weight).toBe('');
  });
  it('the weight becomes the amount; with none, the amount is empty and must be filled in', () => {
    expect(switchFoodMode(bar(), 'amount')).toMatchObject({ mode: 'amount', per: '40', perUnit: 'g' });
    const empty = switchFoodMode(bar({ weight: '', per: '100' }), 'amount');
    expect(empty.per).toBe('');
    expect(customFoodPayload(empty, 'ws')).toHaveProperty('fields.per');
  });
  it('there and back keeps a typed 100 g weight and a drink in ml', () => {
    expect(switchFoodMode(switchFoodMode(bar({ weight: '100' }), 'amount'), 'piece').weight).toBe('100');
    expect(switchFoodMode(switchFoodMode(amount({ per: '330', perUnit: 'ml' }), 'piece'), 'amount')).toMatchObject({ per: '330', perUnit: 'ml' });
  });
  it('choosing the mode already on changes nothing', () => {
    const f = bar();
    expect(switchFoodMode(f, 'piece')).toBe(f);
  });
});

describe('Create a food as 1 piece: words on the screen', () => {
  it('heads the numbers with what they are for', () => {
    expect(numbersHeading(emptyCustomFoodForm())).toBe('For 100 g');
    expect(numbersHeading({ ...emptyCustomFoodForm(), per: '250', perUnit: 'ml' })).toBe('For 250 ml');
    expect(numbersHeading(bar())).toBe('For 1 bar');
    expect(numbersHeading(bar({ piece: 'own', ownWord: 'katori' }))).toBe('For 1 katori');
  });
  it('says what the piece comes to per 100 g, once weight and calories are there', () => {
    expect(pieceCheckLine(bar())).toBe('1 bar (40 g) = 200 kcal. That is 500 kcal per 100 g.');
    expect(pieceCheckLine(bar({ piece: 'own', ownWord: 'katori', weight: '150' }))).toBe('1 katori (150 g) = 200 kcal. That is 133 kcal per 100 g.');
    expect(pieceCheckLine(bar({ weight: '' }))).toBeNull();
    expect(pieceCheckLine(bar({ kcal: '' }))).toBeNull();
    expect(pieceCheckLine(bar({ mode: 'amount' }))).toBeNull();
  });
});

describe('Create a food as 1 piece: editing', () => {
  it('reopens as a piece with its word, weight and numbers', () => {
    expect(reopen(saved())).toMatchObject({ mode: 'piece', piece: 'bar', weight: '40', kcal: '200', protein: '5', carbs: '17', fat: '12' });
    expect(reopen(saved({ piece: 'own', ownWord: 'katori', weight: '150' }))).toMatchObject({ mode: 'piece', piece: 'own', ownWord: 'katori', weight: '150' });
  });
  it('a new weight keeps the piece, never "1 serving"', () => {
    const r = customFoodPayload({ ...reopen(saved()), weight: '50' }, 'ws', 'f');
    expect(r).toMatchObject({ food: { servings: [{ label: 'bar (50 g)', grams: 50 }] } });
  });
  it('an older "1 bar" opens as a piece; its label stays until the word or weight changes', () => {
    const old = reopen({ ...saved(), servings: [{ label: '1 bar', grams: 40 }] });
    expect(old).toMatchObject({ mode: 'piece', piece: 'bar', weight: '40' });
    expect(customFoodPayload(old, 'ws', 'f')).toMatchObject({ food: { servings: [{ label: '1 bar', grams: 40 }] } });
    expect(customFoodPayload({ ...old, piece: 'slice' }, 'ws', 'f')).toMatchObject({ food: { servings: [{ label: 'slice (40 g)' }] } });
    expect(customFoodPayload(switchFoodMode(old, 'amount'), 'ws', 'f')).toMatchObject({ food: { servings: [{ label: '1 serving (40 g)' }] } });
  });
  it('an older serving name survives switching there and back, until the weight changes', () => {
    const there = (f: CustomFoodForm, a: 'amount' | 'piece', b: 'amount' | 'piece') => switchFoodMode(switchFoodMode(f, a), b);
    const servings = (f: CustomFoodForm) => customFoodPayload(f, 'ws', 'f');
    const slices = reopen({ ...saved(), servings: [{ label: '2 slices', grams: 60 }] });
    expect(slices.mode).toBe('amount');
    expect(servings(there(slices, 'piece', 'amount'))).toMatchObject({ food: { servings: [{ label: '2 slices', grams: 60 }] } });
    expect(servings(switchFoodMode(slices, 'piece'))).toMatchObject({ food: { servings: [{ label: 'piece (60 g)', grams: 60 }] } });
    expect(servings(switchFoodMode({ ...switchFoodMode(slices, 'piece'), weight: '50' }, 'amount'))).toMatchObject({ food: { servings: [{ label: '1 serving (50 g)', grams: 50 }] } });
    const old = reopen({ ...saved(), servings: [{ label: '1 bar', grams: 40 }] });
    expect(servings(there(old, 'amount', 'piece'))).toMatchObject({ food: { servings: [{ label: '1 bar', grams: 40 }] } });
  });
  it('amounts, drinks and names with a count stay in the amount mode', () => {
    for (const [label, grams] of [['1 serving (40 g)', 40], ['1 serving', 40], ['1 serving (250 ml)', 250], ['2 slices', 60], ['1 cup (240 ml)', 240], ['30 g', 30]] as const) {
      expect(pieceFromServing({ label, grams }), label).toBeNull();
      expect(reopen({ ...saved(), servings: [{ label, grams }] }).mode, label).toBe('amount');
    }
    expect(pieceWord({ piece: 'bar', ownWord: 'x' })).toBe('bar');
  });
});
