// Sanity checks on the numbers. Expected values come from the frozen Python rules (parse2.py).
import { describe, expect, it } from 'vitest';
import { LabelNotRead, diff, level, limits, type Val } from '../../../src/nutrition/label/checks';
import { pyFormatG, pyRound, pySetOrder } from '../../../src/nutrition/label/py';

const m = (o: Record<string, Val>) => new Map(Object.entries(o));

describe('level', () => {
  it.each([
    [{ kcal: 250, protein: 10, carbs: 40, fat: 5.5 }, 2],
    [{ kcal: 260, protein: 10, carbs: 40, fat: 5.5 }, 2],
    [{ kcal: 300, protein: 10, carbs: 40, fat: 5.5 }, 0],
    [{ kcal: 250, protein: 10, carbs: 40 }, 0],
    [{ kcal: 250, protein: 10, carbs: 40, fat: '<' }, 0],
    [{ kcal: 230, protein: 10, carbs: 40, fat: 5.5, fibre: 5 }, 2],
  ] as [Record<string, Val>, number][])('%j -> %i', (o, l) => expect(level(m(o))).toBe(l));

  it('diff counts fibre a few ways', () => {
    expect(diff(m({ kcal: 230, protein: 10, carbs: 40, fat: 5.5, fibre: 5 }))).toEqual([0.5, 249.5]);
    expect(diff(m({ kcal: 260, protein: 10, carbs: 40, fat: 5.5 }))).toEqual([10.5, 249.5]);
  });

  it('stops where Python raised: fibre "<" next to the four main numbers', () => {
    expect(() => diff(m({ kcal: 250, protein: 10, carbs: 40, fat: 5.5, fibre: '<' }))).toThrow(LabelNotRead);
  });
});

describe('limits', () => {
  it.each([
    [{ kcal: 400, sugar: 10, added: 12, carbs: 9, sat: 3, fat: 2 }, 100, ['added', 'carbs', 'fat', 'sat', 'sugar'], ['kcal', 'sugar', 'added', 'carbs', 'sat', 'fat']],
    [{ kcal: 1000, protein: 110 }, 100, [], []],
    [{ kcal: 1000, protein: 110 }, null, [], ['kcal', 'protein']],
    [{ kcal: 50, protein: 40, carbs: 60, fat: 10 }, 100, ['carbs', 'fat', 'kcal', 'protein'], ['kcal', 'protein', 'carbs', 'fat']],
    [{ kcal: 20, fat: 10 }, null, ['fat', 'kcal'], ['kcal', 'fat']],
    [{ sodium: 7000 }, 100, ['sodium'], ['sodium']],
    [{ sodium: 50000 }, null, [], []],
  ] as [Record<string, number>, number | null, string[], string[]][])('%j per %s', (o, basis, chk, kept) => {
    const v = new Map(Object.entries(o));
    expect([...limits(v, basis)].sort()).toEqual(chk);
    expect([...v.keys()]).toEqual(kept);
  });
});

describe('Python number helpers', () => {
  it.each([
    [2.675, 2, 2.67],
    [0.125, 2, 0.12],
    [0.375, 2, 0.38],
    [1.0005, 3, 1.0],
    [2.5, 0, 2],
    [3.5, 0, 4],
    [123456.5, 0, 123456],
    [1e-5, 3, 0],
  ])('round(%s, %i) = %s', (x, nd, want) => expect(pyRound(x, nd)).toBe(want));

  it.each([
    [2.675, '2.675'],
    [1e-5, '1e-05'],
    [123456.5, '123456'],
    [1234567, '1.23457e+06'],
    [0, '0'],
  ])("'%%g' %% %s = %s", (x, s) => expect(pyFormatG(x)).toBe(s));

  it('iterates a set in the same order as CPython 3.9', () => {
    expect(pySetOrder([0.5, 10, 3.25, 7, 0.1, 100])).toEqual([0.5, 0.1, 3.25, 100, 7, 10]);
    expect(pySetOrder([1.4, 0.2, 33, 2, 1e-6, 0.7])).toEqual([0.2, 1.4, 2, 33, 0.7, 1e-6]);
    expect(pySetOrder([2, 2, 1])).toEqual([1, 2]);
  });
});
