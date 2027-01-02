import { describe, expect, it } from 'vitest';
import {
  AMOUNT_EMPTY,
  AMOUNT_TOO_SMALL,
  SAVE_NEEDS_NAME,
  SAVE_NEEDS_NUMBERS,
  mealFoodPayload,
  saveFoodCheck,
} from '../../src/nutrition/create-meal-food';

const numbers = (over: Partial<Record<'calories' | 'protein' | 'carbs' | 'fat', string>> = {}) => ({ calories: '210', protein: '20', carbs: '0', fat: '0', ...over });
const WS = '11111111-1111-4111-8111-111111111111';
const bar = { name: 'Protein bar', macros: { calories: 210, protein: 20, carbs: 0, fat: 0 }, label: {}, amount: '150', unit: 'g' as const };

describe('saveFoodCheck ("Log and save" before the sheet)', () => {
  it('passes with a name and all four numbers, 0 included', () => {
    expect(saveFoodCheck({ name: 'Protein bar', numbers: numbers() })).toEqual({ ok: true });
  });

  it('names the empty boxes and shows the one line when a number is missing', () => {
    expect(saveFoodCheck({ name: 'Protein bar', numbers: numbers({ protein: '', carbs: ' ', fat: '' }) })).toEqual({
      ok: false,
      name: null,
      missing: ['protein', 'carbs', 'fat'],
      line: SAVE_NEEDS_NUMBERS,
    });
    expect(SAVE_NEEDS_NUMBERS).toBe('To save it, fill in all four numbers. 0 is fine.');
  });

  it('puts today\'s name message on the name box, with no line when the numbers are all there', () => {
    expect(saveFoodCheck({ name: '  ', numbers: numbers() })).toEqual({ ok: false, name: SAVE_NEEDS_NAME, missing: [], line: null });
    expect(SAVE_NEEDS_NAME).toBe('Give the food a name.');
  });

  it('shows both when the name and numbers are missing', () => {
    const r = saveFoodCheck({ name: '', numbers: numbers({ calories: '' }) });
    expect(r).toEqual({ ok: false, name: SAVE_NEEDS_NAME, missing: ['calories'], line: SAVE_NEEDS_NUMBERS });
  });
});

describe('mealFoodPayload (the sheet: numbers per 100 g from the typed amount)', () => {
  it('saves the food per 100 g of what was typed, with the amount as its serving', () => {
    const r = mealFoodPayload(bar, WS);
    expect(r).toEqual({
      food: {
        workspace_id: WS,
        name: 'Protein bar',
        kcal: 140,
        protein: 13.33,
        carbs: 0,
        fat: 0,
        servings: [{ label: '1 serving (150 g)', grams: 150 }],
      },
    });
  });

  it('keeps ml, and 100 adds no extra serving', () => {
    const r = mealFoodPayload({ ...bar, amount: '100', unit: 'ml' }, WS);
    expect('food' in r && r.food.servings).toEqual([{ label: '1 serving (100 ml)', grams: 100 }]);
    const g = mealFoodPayload({ ...bar, amount: '100' }, WS);
    expect('food' in g && g.food.servings).toBeUndefined();
  });

  it('carries the optional label numbers, per 100 g too', () => {
    const r = mealFoodPayload({ ...bar, macros: { calories: 400, protein: 20, carbs: 40, fat: 10 }, label: { sugar: 10, addedSugar: 4, fiber: 6, satFat: 2, sodium: 300 }, amount: '200' }, WS);
    expect('food' in r ? r.food : r).toMatchObject({ sugar: 5, fiber: 3, sat_fat: 1, sodium: 150, micros: { addedSugar: 2 } });
  });

  it('reads a comma as the client meant it', () => {
    const r = mealFoodPayload({ ...bar, amount: '1,5' }, WS);
    expect(r).toEqual({ error: AMOUNT_TOO_SMALL });
    const ok = mealFoodPayload({ ...bar, amount: '150,5' }, WS);
    expect('food' in ok).toBe(true);
  });

  it('asks for the amount when it is empty, and never assumes 100', () => {
    expect(mealFoodPayload({ ...bar, amount: '' }, WS)).toEqual({ error: AMOUNT_EMPTY });
    expect(mealFoodPayload({ ...bar, amount: '   ' }, WS)).toEqual({ error: AMOUNT_EMPTY });
    expect(AMOUNT_EMPTY).toBe('Type how much it was. A guess is fine.');
  });

  it('says the amount is too little when the macros would outweigh it', () => {
    // 30 + 60 + 20 g cannot fit in 100 g.
    expect(mealFoodPayload({ ...bar, macros: { calories: 500, protein: 30, carbs: 60, fat: 20 }, amount: '100' }, WS)).toEqual({ error: AMOUNT_TOO_SMALL });
    expect(AMOUNT_TOO_SMALL).toBe('That is too little for these numbers. Check the amount.');
  });

  it('says the amount is too little when the calories are too high for it', () => {
    // 210 kcal in 20 g is 1050 kcal per 100 g, above the 1000 limit.
    expect(mealFoodPayload({ ...bar, amount: '20' }, WS)).toEqual({ error: AMOUNT_TOO_SMALL });
  });

  it('says too little under 1 g, and names the top limit above 5000', () => {
    expect(mealFoodPayload({ ...bar, amount: '0' }, WS)).toEqual({ error: AMOUNT_TOO_SMALL });
    expect(mealFoodPayload({ ...bar, amount: '0.4' }, WS)).toEqual({ error: AMOUNT_TOO_SMALL });
    expect(mealFoodPayload({ ...bar, amount: '6000' }, WS)).toEqual({ error: 'That is more than 5000 g. Check the amount.' });
    expect(mealFoodPayload({ ...bar, amount: '6000', unit: 'ml' }, WS)).toEqual({ error: 'That is more than 5000 ml. Check the amount.' });
  });

  it('asks for a number when the amount is not one', () => {
    expect(mealFoodPayload({ ...bar, amount: 'abc' }, WS)).toEqual({ error: 'Type a number, like 150.' });
  });

  it('passes on a name problem', () => {
    expect(mealFoodPayload({ ...bar, name: ' ' }, WS)).toEqual({ error: SAVE_NEEDS_NAME });
  });
});
