import { describe, expect, it } from 'vitest';
import {
  cleanRegions,
  foodNorm,
  foodSearchScore,
  formatMeasure,
  formatMeasureQty,
  householdServing,
  householdUnitLabel,
  householdUnitsFor,
  measureGrams,
  rankFoodsByRegion,
  type RankableFood,
} from '../../src';

describe('foodNorm', () => {
  it.each([
    ['feijão', 'feijao'],
    ['Pão de Queijo', 'pao de queijo'],
    ['açaí', 'acai'],
    ['köfte', 'kofte'],
    ['Yoğurt', 'yogurt'],
    ['YOĞURT', 'yogurt'],
    ['IŞIK İçli Köfte', 'isik icli kofte'],
    ['ısırgan', 'isirgan'],
    ['şeker çorbası', 'seker corbasi'],
    ['Süt', 'sut'],
    ['Aloo', 'alu'],
    ['Aaloo gobhi', 'alu gobi'],
    ['dal', 'dal'],
    ['Daal', 'dal'],
    ['dhal', 'dal'],
    ['Panir', 'paneer'],
    ['paneer', 'paneer'],
    ['  dal   tadka ', 'dal tadka'],
    ['dal-tadka', 'dal tadka'],
  ])('%s -> %s', (input, out) => {
    expect(foodNorm(input)).toBe(out);
  });

  it('keeps Devanagari and its matras untouched', () => {
    expect(foodNorm('  आलू  गोभी ')).toBe('आलू गोभी');
    expect(foodNorm('दाल')).toBe('दाल');
  });

  it('does not swallow unrelated words', () => {
    expect(foodNorm('dale')).toBe('dale');
    expect(foodNorm('dalia')).toBe('dalia');
    expect(foodNorm('')).toBe('');
    expect(foodNorm(null)).toBe('');
    expect(foodNorm(undefined)).toBe('');
    expect(foodNorm(5 as unknown as string)).toBe('');
  });
});

const usda: RankableFood = { name: 'Lentils, cooked', source: 'usda' };
const dal: RankableFood = { name: 'Dal tadka', aliases: ['दाल तड़का', 'daal tadka'], regions: ['IN'], source: 'sovafit' };
const tr: RankableFood = { name: 'Mercimek çorbası', regions: ['TR'], source: 'national' };

describe('foodSearchScore', () => {
  it('scores exact 3, prefix 2, all words 1.5, partial below 1, none 0', () => {
    expect(foodSearchScore('dal tadka', dal, null)).toBe(3);
    expect(foodSearchScore('dal', dal, null)).toBe(2);
    expect(foodSearchScore('tadka dal', dal, null)).toBe(1.5);
    expect(foodSearchScore('dal rice', dal, null)).toBeLessThan(1);
    expect(foodSearchScore('pizza', dal, null)).toBe(0);
  });
  it('matches through spelling variants and aliases', () => {
    expect(foodSearchScore('daal tadka', dal, null)).toBe(3);
    expect(foodSearchScore('दाल', dal, null)).toBe(2);
  });
  it('returns null-region and non-matching-region scores as plain text score', () => {
    expect(foodSearchScore('dal tadka', dal, ['BR'])).toBe(foodSearchScore('dal tadka', dal, null));
  });
  it('adds region boost and source weight only for a matching region', () => {
    expect(foodSearchScore('dal tadka', dal, ['in'])).toBeCloseTo(3 + 0.5 + 0.2);
    expect(foodSearchScore('dal tadka', dal, ['BR'])).toBe(3);
    expect(foodSearchScore('mercimek', tr, ['TR'])).toBeCloseTo(2 + 0.5 + 0.1);
  });
});

describe('rankFoodsByRegion', () => {
  const items = [usda, dal, tr];
  const pick = (f: RankableFood) => f;
  it('null or empty region leaves the order unchanged', () => {
    expect(rankFoodsByRegion(items, 'dal', null, pick)).toEqual(items);
    expect(rankFoodsByRegion(items, 'dal', [], pick)).toEqual(items);
    expect(rankFoodsByRegion(items, 'dal', ['x', ''], pick)).toEqual(items);
  });
  it('puts regional matches first and keeps every global result', () => {
    const lentil: RankableFood = { name: 'Dal makhani', source: 'usda' };
    const out = rankFoodsByRegion([lentil, dal], 'dal', ['IN'], pick);
    expect(out[0]).toBe(dal);
    expect(out).toHaveLength(2);
    expect(rankFoodsByRegion(items, 'dal', ['IN'], pick)).toHaveLength(3);
  });
  it('is stable on ties', () => {
    const a: RankableFood = { name: 'Rice' };
    const b: RankableFood = { name: 'Rice' };
    expect(rankFoodsByRegion([a, b], 'rice', ['IN'], pick)).toEqual([a, b]);
    expect(rankFoodsByRegion([b, a], 'rice', ['IN'], pick)[0]).toBe(b);
  });
});

describe('cleanRegions', () => {
  it('upper-cases, dedupes and drops invalid codes', () => {
    expect(cleanRegions(['in', 'IN', ' br ', 'x', 'USA'])).toEqual(['IN', 'BR']);
    expect(cleanRegions(null)).toBeNull();
    expect(cleanRegions([])).toBeNull();
  });
});

describe('household units', () => {
  it('lists the planned units per region', () => {
    expect(householdUnitsFor('in').map((u) => u.local)).toEqual(['katori', 'roti', 'piece', 'glass', 'ladle']);
    expect(householdUnitsFor('BR').map((u) => u.local)).toEqual(['colher de sopa', 'xícara', 'concha', 'fatia']);
    expect(householdUnitsFor('TR').map((u) => u.local)).toEqual(['yemek kaşığı', 'su bardağı', 'dilim', 'porsiyon']);
    expect(householdUnitsFor('US')).toEqual([]);
    expect(householdUnitsFor(null)).toEqual([]);
    expect(householdUnitsFor('constructor')).toEqual([]);
  });
  it('labels with an English hint', () => {
    const [katori, , piece] = householdUnitsFor('IN');
    const [, xicara] = householdUnitsFor('BR');
    const [, bardak] = householdUnitsFor('TR');
    expect(householdUnitLabel(katori!)).toBe('katori (bowl)');
    expect(householdUnitLabel(piece!)).toBe('piece');
    expect(householdUnitLabel(xicara!)).toBe('xícara (cup)');
    expect(householdUnitLabel(bardak!)).toBe('su bardağı (glass)');
  });
  it('maps to the grams-per-serving shape', () => {
    const katori = householdUnitsFor('IN')[0]!;
    expect(householdServing(katori, 150)).toEqual({ label: 'katori (bowl)', grams: 150 });
    expect(householdServing(katori, 0)).toBeNull();
    expect(householdServing(katori, Number.NaN)).toBeNull();
  });
  it('formats quantities and grams', () => {
    expect(formatMeasureQty(1)).toBe('1');
    expect(formatMeasureQty(0.5)).toBe('½');
    expect(formatMeasureQty(1.5)).toBe('1½');
    expect(formatMeasureQty(2.75)).toBe('2¾');
    expect(formatMeasureQty(1.33)).toBe('1.33');
    expect(formatMeasureQty(-1)).toBe('0');
    expect(formatMeasure(1, 'concha (ladle)')).toBe('1 concha (ladle)');
    expect(measureGrams(1.5, { label: 'katori (bowl)', grams: 150 })).toBe(225);
  });
});
