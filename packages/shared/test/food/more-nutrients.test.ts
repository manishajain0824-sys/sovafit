import { describe, expect, it } from 'vitest';
import { completeLabel, hasNutrients, nutrientText, nutrientsOf, partialNote, sumNutrients } from '../../src/index';

const full = { sugar: 18, addedSugar: 6, fiber: 4, satFat: 2, sodium: 480 };
const no = { sugar: false, addedSugar: false, fiber: false, satFat: false, sodium: false };

describe('sumNutrients', () => {
  it('adds up a meal whose foods all have every number: nothing is partial', () => {
    const s = sumNutrients([nutrientsOf(full), nutrientsOf({ ...full, sodium: 20 })]);
    expect(s).toEqual({ values: { sugar: 36, addedSugar: 12, fiber: 8, satFat: 4, sodium: 500 }, partial: no });
    expect(partialNote(s, 'foods')).toBeNull();
  });
  it('a number no food has stays unknown, and is not called partial', () => {
    const s = sumNutrients([nutrientsOf({ sugar: 1 }), nutrientsOf({ sugar: 2 })]);
    expect(s.values).toEqual({ sugar: 3, addedSugar: null, fiber: null, satFat: null, sodium: null });
    expect(s.partial).toEqual(no);
    expect(partialNote(s, 'foods')).toBeNull();
  });
  it('a number only some foods have is summed and marked partial, only that one', () => {
    const s = sumNutrients([nutrientsOf(full), nutrientsOf({ sugar: 14.4, addedSugar: 0, satFat: 0, sodium: 1 })]);
    expect(s.values.fiber).toBe(4);
    expect(s.partial).toEqual({ ...no, fiber: true });
    expect(partialNote(s, 'foods')).toBe('Some foods don’t have every number, so the real total can be higher.');
  });
  it('a known 0 is a number: it is not unknown and makes nothing partial', () => {
    const s = sumNutrients([nutrientsOf({ satFat: 0 }), nutrientsOf({ satFat: 0 })]);
    expect(s.values.satFat).toBe(0);
    expect(s.partial.satFat).toBe(false);
    expect(hasNutrients(s)).toBe(true);
  });
  it('a partial meal keeps the day partial, even when every meal has the number', () => {
    const lunch = sumNutrients([nutrientsOf({ fiber: 2 }), nutrientsOf({})]);
    const day = sumNutrients([lunch, nutrientsOf({ fiber: 3 })]);
    expect(day.values.fiber).toBe(5);
    expect(day.partial.fiber).toBe(true);
    expect(partialNote(day, 'meals')).toBe('Some meals don’t have every number, so the real total can be higher.');
  });
  it('knows nothing for no meals, or meals without any number: no line is shown', () => {
    for (const parts of [[], [nutrientsOf(undefined), nutrientsOf(null), nutrientsOf({})]]) {
      const s = sumNutrients(parts);
      expect(hasNutrients(s)).toBe(false);
      expect(partialNote(s, 'meals')).toBeNull();
    }
  });
});

describe('added sugars above total sugars', () => {
  it('is unknown when both sums are complete and still disagree', () => {
    expect(sumNutrients([nutrientsOf({ sugar: 2, addedSugar: 10 }), nutrientsOf({ sugar: 1, addedSugar: 1 })]).values).toMatchObject({ sugar: 3, addedSugar: null });
  });
  it('stays on the day when the total misses a meal: 5 g of 5 g, then a meal that knows only 3 g added', () => {
    const s = sumNutrients([nutrientsOf({ sugar: 5, addedSugar: 5 }), nutrientsOf({ addedSugar: 3 })]);
    expect(s.values).toMatchObject({ sugar: 5, addedSugar: 8 });
    expect(s.partial).toMatchObject({ sugar: true, addedSugar: false });
    expect(partialNote(s, 'meals')).not.toBeNull();
  });
  it('shows both when two foods each know only one of the two, both marked partial', () => {
    const s = sumNutrients([nutrientsOf({ addedSugar: 10 }), nutrientsOf({ sugar: 2 })]);
    expect(s.values).toMatchObject({ sugar: 2, addedSugar: 10 });
    expect(s.partial).toMatchObject({ sugar: true, addedSugar: true });
    expect(completeLabel(s)).toBeUndefined();
  });
  it('keeps equal sums, whatever adding tenths does', () => {
    expect(sumNutrients([nutrientsOf({ sugar: 0.3, addedSugar: 0.1 }), nutrientsOf({ sugar: 0, addedSugar: 0.2 })]).values.addedSugar).toBeCloseTo(0.3);
  });
});

describe('nutrientText', () => {
  it('rounds once, at the end, with the unit of the number', () => {
    const s = sumNutrients([nutrientsOf({ sugar: 0.1, sodium: 640.4 }), nutrientsOf({ sugar: 0.2, sodium: 600.4 })]);
    expect(nutrientText('sugar', s.values.sugar)).toBe('0.3 g');
    expect(nutrientText('sodium', s.values.sodium)).toBe('1,241 mg');
  });
  it('tells a known 0 from an unknown number', () => {
    expect(nutrientText('addedSugar', 0)).toBe('0 g');
    expect(nutrientText('addedSugar', null)).toBe('—');
  });
});

describe('completeLabel', () => {
  it('keeps what every part knows (a 0 too) and leaves out partial and unknown numbers', () => {
    expect(completeLabel(sumNutrients([nutrientsOf({ sugar: 5, fiber: 0 }), nutrientsOf({ fiber: 0 })]))).toEqual({ fiber: 0 });
    expect(completeLabel(nutrientsOf(null))).toBeUndefined();
  });
  it('rounds to the one decimal that is saved, and never sends more added than total sugars', () => {
    expect(completeLabel(sumNutrients([nutrientsOf({ sugar: 0.1 }), nutrientsOf({ sugar: 0.2 })]))).toEqual({ sugar: 0.3 });
    expect(completeLabel(nutrientsOf({ sugar: 0.32, addedSugar: 0.36 }))).toEqual({ sugar: 0.3 });
  });
});
