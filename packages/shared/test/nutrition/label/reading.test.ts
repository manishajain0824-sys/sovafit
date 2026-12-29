// Number reading and name matching. Expected values come from the frozen Python rules (parse2.py).
import { describe, expect, it } from 'vitest';
import { closestMatch, sequenceRatio } from '../../../src/nutrition/label/py';
import { clean, fold, kind, num, toks, type Line } from '../../../src/nutrition/label/text';

const line = (t0: string): Line => {
  const t = clean(t0);
  return { t, x0: 0, x1: t.length, yl: 0, yr: 0, h: 1, cy: 0, s: null, words: [] };
};
const read = (t: string) => toks(line(t)).map((x) => [x.v, x.raw, x.lt, x.u, x.pct, x.paren]);

describe('num', () => {
  it.each([
    ['12,5', 12.5],
    ['1,200', null], // thousands or decimals: unsure
    ['0.500', 0.5],
    ['03', null], // a lost decimal point
    ['007', null],
    ['0', 0],
    ['1.2.3', null],
  ])('%s -> %s', (s, v) => expect(num(s)).toBe(v));
});

describe('toks', () => {
  it.each([
    ['<0.5 g', [[0.5, '0.5', true, 'g', false, false]]],
    ['≤ 1 g', [[1, '1', true, 'g', false, false]]],
    ['Protein 11 g', [[11, '11', false, 'g', false, false]]],
    ['79 33 g', [[79, '79', false, '', false, false], [33, '33', false, 'g', false, false]]],
    ['Energy 250 kcal / 1046 kJ', [[250, '250', false, 'kcal', false, false], [1046, '1046', false, 'kj', false, false]]],
    ['Sodium 120mg (5%)', [[120, '120', false, 'mg', false, false], [5, '5', false, '%', true, true]]],
    ['O,5 g', [[0.5, '0,5', false, 'g', false, false]]],
    ['12 KCALS', [[12, '12', false, 'kcal', false, false]]],
    ['3 €', [[3, '3', false, 'g', false, false]]],
    ['Yağ 3,2 ğ', [[3.2, '3,2', false, 'g', false, false]]],
  ])('%s', (t, want) => expect(read(t)).toEqual(want));

  it('drops "79 33 g" only when the two numbers sit close together', () => {
    // parse2 keeps both values here because the fallback x positions are far apart (one unit per character)
    expect(read('79 33 g').map((r) => r[0])).toEqual([79, 33]);
    const o = line('79 33 g');
    o.h = 10;
    expect(toks(o).map((x) => x.v)).toEqual([null, null]);
  });

  it('known gap kept from the tested rules: a letter I or l read for 1 is not a number', () => {
    expect(read('Protein I,5 g')).toEqual([]);
    expect(read('Fat Il g')).toEqual([]);
    expect(read('Sugar l.2 g')).toEqual([]);
  });
});

describe('names', () => {
  it.each([
    ['Doymuş Yağ', 'sat'],
    ['Gorduras saturadas', 'sat'],
    ['Total Fat', 'fat'],
    ['Açúcares', 'sugar'],
    ['Karbonhidrat', 'carbs'],
    ['Carbohidrate', 'carbs'],
    ['proteim', 'protein'],
    ['Energia (kcal)', 'kcal'],
    ['of which sugars', 'sugar'],
    ['Energy from fat', 'ignore'],
    ['वसा', 'fat'],
    ['Sodyum', 'sodium'],
    ['Tuz', 'salt'],
    ['Fibra alimentar', 'fibre'],
    ['Lif', 'fibre'],
    ['Saturated fatty acids', 'sat'],
    ['Dietary fibre', 'fibre'],
    ['Kolesterol', 'other'],
    ['Enerji ve Besin Ögeleri', 'kcal'],
    ['Sugers total', 'sugar'],
    ['Batch 12', null],
  ])('%s -> %s', (t, k) => expect(kind(t)).toBe(k));

  it('folds case and accents like Python', () => {
    expect(fold('DOYMUŞ YAĞ İçin ß')).toBe('doymus yag icin ss');
    expect(fold('संतृप्त')).toBe('संतृप्त'); // Devanagari signs stay
  });

  it('matches misspellings like difflib', () => {
    expect(sequenceRatio('proteinz', 'protein')).toBe(0.9333333333333333);
    expect(closestMatch('carbohydrats', ['carbohydrate', 'carbohydrates'], 0.8)).toBe('carbohydrates');
    expect(closestMatch('xyzzy', ['sugar'], 0.8)).toBeNull();
  });
});
