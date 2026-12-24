import { describe, expect, it } from 'vitest';
import { foodFromVersionRow, servingDisplay, startingAmount } from '../../src';

describe('servingDisplay', () => {
  it('cleans the branded gram label', () => {
    expect(servingDisplay('74 GRM (74 g)')).toBe('74 g');
    expect(servingDisplay('28.5 GRM (28.5 g)')).toBe('28.5 g');
  });
  it('turns unit codes into units and keeps real household text', () => {
    expect(servingDisplay('1 cup (240 MLT)')).toBe('1 cup (240 ml)');
    expect(servingDisplay('240 MLT (240 g)')).toBe('240 ml (240 g)');
    expect(servingDisplay('1 bar (45 g)')).toBe('1 bar (45 g)');
    expect(servingDisplay('100 g')).toBe('100 g');
    expect(servingDisplay('oz')).toBe('oz');
  });
  it('says a weight already in the label once', () => {
    expect(servingDisplay('1 pouch (26g) (26 g)')).toBe('1 pouch (26g)');
    expect(servingDisplay('1 can (330 ml) (330 MLT)')).toBe('1 can (330 ml)');
    expect(servingDisplay('1 pouch (26g) (30 g)')).toBe('1 pouch (26g) (30 g)');
  });
  it('does not collapse different amounts', () => {
    expect(servingDisplay('2 GRM (74 g)')).toBe('2 g (74 g)');
  });
});

describe('startingAmount', () => {
  const choices = [{ label: '1 medium' }, { label: '100 g' }];
  it('uses the last serving and amount when the serving still exists', () => {
    expect(startingAmount(choices, { servingLabel: '100 G', quantity: 1.5 })).toEqual({ servingLabel: '100 g', quantity: 1.5 });
  });
  it('falls back to the first serving x 1', () => {
    expect(startingAmount(choices)).toEqual({ servingLabel: null, quantity: 1 });
    expect(startingAmount(choices, { servingLabel: 'gone', quantity: 3 })).toEqual({ servingLabel: null, quantity: 1 });
  });
});

describe('foodFromVersionRow last', () => {
  const row = { id: 'v', food_id: 'f', name: 'Rice', brand: null, kcal: 1, protein_g: 1, carbs_g: 1, fat_g: 1, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, micros: {}, servings: [{ label: '1 cup', grams: 158 }] };
  it('carries the last serving and amount', () => {
    expect(foodFromVersionRow(row, 'usda', { servingLabel: '1 cup', quantity: 2 }).last).toEqual({ servingLabel: '1 cup', quantity: 2 });
  });
  it('has none without it or with a bad amount', () => {
    expect(foodFromVersionRow(row, 'usda').last).toBeUndefined();
    expect(foodFromVersionRow(row, 'usda', { servingLabel: '1 cup', quantity: 0 }).last).toBeUndefined();
  });
});
