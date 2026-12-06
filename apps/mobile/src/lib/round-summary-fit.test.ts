import { describe, expect, it } from 'vitest';
import { compactValue, dropsSuffix, partWidth, summaryFit, summarySizes, SUMMARY_MIN_DOT } from './round-summary-fit';

// The folded line's room for its parts, measured on the staging build (reviews/pr104/final2): between "Round 2" and
// the chevron, about 175 pt on an iPhone SE and 203 pt on an iPhone 17.
const SE = 175;
// The current round's line is narrower (its card's padding): about 172 pt on an iPhone SE (reviews/pr120).
const SE_CURRENT = 172;
const PHONE = 203;
const THREE = ['44 × 10', '66 × 10', '220 × 10'];

const strict = (fit: ReturnType<typeof summaryFit>, parts: number) => {
  expect(fit.shown).toBe(parts);
  expect(fit.ellipsis).toBe(false);
};

describe('summaryFit: a folded round, one line, the biggest size that fits', () => {
  it('full size is the mock-up: 20 pt dot, 12 pt numeral, 15 pt value, 5 / 11 pt gaps', () => {
    expect(summarySizes(1)).toEqual({ dot: 20, numeral: 12, value: 15, dotGap: 5, partGap: 11 });
  });

  it('the width estimate never comes in under the staging build', () => {
    expect(partWidth('44 × 10', summarySizes(0.75, 1, true)) - summarySizes(0.75, 1, true).dot - summarySizes(0.75, 1, true).dotGap).toBeGreaterThanOrEqual(37);
    expect(partWidth('220 × 10', summarySizes(0.8)) - summarySizes(0.8).dot - summarySizes(0.8).dotGap).toBeGreaterThanOrEqual(46);
  });

  it('two exercises are full size on an iPhone SE and an iPhone 17', () => {
    for (const room of [SE, PHONE]) {
      const fit = summaryFit(['45 × 10', '70 × 12'], room);
      strict(fit, 2);
      expect(fit.sizes).toEqual(summarySizes(1));
      expect(fit.texts).toEqual(['45 × 10', '70 × 12']);
    }
  });

  it('iPhone SE, two exercises with large values: both whole, stepping down only as needed', () => {
    const fit = summaryFit(['225 × 10', '185 × 10'], SE);
    strict(fit, 2);
    expect(fit.sizes.value).toBeLessThan(15);
    // On an iPhone 17 the same pair stays full size.
    expect(summaryFit(['225 × 10', '185 × 10'], PHONE).sizes).toEqual(summarySizes(1));
  });

  it('iPhone SE, three exercises: every value whole on one line', () => {
    strict(summaryFit(THREE, SE), 3);
  });

  it('iPhone SE, three exercises and their drops: every value and the count, on one line', () => {
    const fit = summaryFit(THREE, SE, 1, 3);
    strict(fit, 3);
    expect(fit.suffix).toBe('+3↓');
    expect(fit.texts).toEqual(['44×10', '66×10', '220×10']);
    expect(fit.sizes.dot).toBeGreaterThanOrEqual(SUMMARY_MIN_DOT);
    expect(fit.sizes.value).toBeGreaterThanOrEqual(10.5);
  });

  it('iPhone SE, the current round: 225×10 185×10 220×10 and +3↓, every value whole (device check of #120)', () => {
    const fit = summaryFit(['225 × 10', '185 × 10', '220 × 10'], SE_CURRENT, 1, 3);
    strict(fit, 3);
    expect(fit.texts).toEqual(['225×10', '185×10', '220×10']);
    expect(fit.suffix).toBe('+3↓');
    expect(fit.sizes.dot).toBeGreaterThanOrEqual(SUMMARY_MIN_DOT);
    // The same values without drops never take the extra step.
    expect(summaryFit(['225 × 10', '185 × 10', '220 × 10'], SE_CURRENT).sizes.value).toBeGreaterThanOrEqual(10.5);
  });

  it('iPhone 17, three exercises and their drops: every value and the count, on one line', () => {
    const fit = summaryFit(THREE, PHONE, 1, 3);
    strict(fit, 3);
    expect(fit.suffix).not.toBeNull();
  });

  it('iPhone 17, three exercises: as big as fits, spaced like the mock-up', () => {
    const fit = summaryFit(THREE, PHONE);
    strict(fit, 3);
    expect(fit.texts).toEqual(THREE);
  });

  it('two exercises and a drop count fit an iPhone SE', () => {
    const fit = summaryFit(['132.5 × 10', '70 × 12'], SE, 1, 2);
    strict(fit, 2);
    expect(fit.suffix).not.toBeNull();
  });

  it('the dots never go under 14 pt', () => {
    expect(summarySizes(0.7, 1, true).dot).toBe(SUMMARY_MIN_DOT);
  });

  it('far too wide: the drops count stays, values are cut before it', () => {
    const fit = summaryFit(['132.5 × 10 100 × 8', '132.5 × 10', '132.5 × 10', '132.5 × 10'], SE, 1, 3);
    expect(fit).toMatchObject({ suffix: '+3↓', ellipsis: true });
    expect(fit.shown).toBeLessThan(4);
  });

  it('the drops count: full and compact', () => {
    expect(dropsSuffix(0)).toBeNull();
    expect(dropsSuffix(1)).toBe('· +1 drop');
    expect(dropsSuffix(2)).toBe('· +2 drops');
    expect(dropsSuffix(3, true)).toBe('+3↓');
    expect(compactValue('220 × 10')).toBe('220×10');
  });

  it('Dynamic Type grows the line, capped at 130%', () => {
    expect(summarySizes(1, 2)).toMatchObject({ dot: 26, value: 19.5 });
  });

  it('before the line is measured, every part shows at full size', () => {
    expect(summaryFit(['45 × 10', '70 × 12', '25 × 12', '30 × 15'], 0)).toMatchObject({ shown: 4, ellipsis: false });
  });
});
