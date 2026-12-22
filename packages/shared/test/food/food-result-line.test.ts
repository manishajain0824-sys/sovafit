import { describe, expect, it } from 'vitest';
import { foodResultLine, volumeOfServing } from '../../src/food/food-result-line';

// Per-100 g numbers copied from the local food data rows named in each case.
const EGG = { kcal: 148, p: 12.4, c: 0.96, f: 9.96 }; // Eggs, Grade A, Large, egg whole
const GRAPE = { kcal: 27, p: 0.9, c: 5.8, f: 0.5 };
const COFFEE = { kcal: 1, p: 0.12, c: 0, f: 0.02 }; // Coffee, brewed

describe('foodResultLine', () => {
  it('serving first, whole-number macros in app order, scaled to the serving grams', () => {
    const line = foodResultLine({ serving: { label: '1 whole without shell', grams: 50.3 }, ...EGG, unitSystem: 'us' });
    expect(line).toBe('1 whole without shell · 74 kcal · P 6 · C 0 · F 5');
  });

  it('uses the serving grams, never 100 g', () => {
    const line = foodResultLine({ serving: { label: '5 tomatoes', grams: 49.7 }, kcal: 27, p: 0.1, c: 6.4, f: 0.1, unitSystem: 'us' });
    expect(line).toBe('5 tomatoes · 13 kcal · P 0 · C 3 · F 0');
    expect(GRAPE.kcal).toBe(27);
  });

  it('liquid with a cup serving: US shows the cup, metric shows 240 ml (US and metric agree on the same serving)', () => {
    const base = { serving: { label: '1 cup (8 fl oz)', grams: 240 }, ...COFFEE, isLiquid: true };
    expect(foodResultLine({ ...base, unitSystem: 'us' })).toBe('1 cup · 2 kcal · P 0 · C 0 · F 0');
    expect(foodResultLine({ ...base, unitSystem: 'metric' })).toBe('240 ml · 2 kcal · P 0 · C 0 · F 0');
  });

  it('fl oz servings: US keeps fl oz, metric is 30 ml per fl oz', () => {
    const base = { serving: { label: '1 espresso cup (2 fl oz)', grams: 60 }, kcal: 9, p: 0.1, c: 1.7, f: 0.2, isLiquid: true };
    expect(foodResultLine({ ...base, unitSystem: 'us' })).toBe('2 fl oz · 5 kcal · P 0 · C 1 · F 0');
    expect(foodResultLine({ ...base, unitSystem: 'metric' })).toBe('60 ml · 5 kcal · P 0 · C 1 · F 0');
  });

  it('ml comes from the volume label, not from the grams (milk: 244 g in a cup is still 240 ml)', () => {
    const milk = { serving: { label: '1 cup', grams: 244 }, kcal: 61, p: 3.27, c: 4.63, f: 3.2, isLiquid: true };
    expect(foodResultLine({ ...milk, unitSystem: 'metric' })).toBe('240 ml · 149 kcal · P 8 · C 11 · F 8');
    expect(foodResultLine({ ...milk, serving: { label: '1 cup', grams: 300 }, unitSystem: 'metric' }).startsWith('240 ml')).toBe(true);
  });

  it('a liquid with no volume serving keeps its own label, never ml and never per 100 g', () => {
    const line = foodResultLine({ serving: { label: '1 bottle/can', grams: 202 }, kcal: 71, p: 1, c: 12, f: 1.5, isLiquid: true, unitSystem: 'metric' });
    expect(line.startsWith('1 bottle/can · 143 kcal')).toBe(true);
    expect(line).not.toContain('ml');
  });

  it('a solid cup is not turned into ml', () => {
    const line = foodResultLine({ serving: { label: '1 cup, shredded', grams: 113 }, kcal: 141, p: 31.7, c: 3.5, f: 0, unitSystem: 'metric' });
    expect(line).toBe('1 cup, shredded · 159 kcal · P 36 · C 4 · F 0');
  });
});

describe('volumeOfServing', () => {
  it('reads cups and fl oz from the label only', () => {
    expect(volumeOfServing('1 cup (8 fl oz)')).toEqual({ ml: 240, us: '1 cup' });
    expect(volumeOfServing('1 cup')).toEqual({ ml: 240, us: '1 cup' });
    expect(volumeOfServing('0.5 cup')).toEqual({ ml: 120, us: '0.5 cup' });
    expect(volumeOfServing('6 fl oz')).toEqual({ ml: 180, us: '6 fl oz' });
    expect(volumeOfServing('1 serving 6 fl oz')).toEqual({ ml: 180, us: '6 fl oz' });
    expect(volumeOfServing('1 slice')).toBeNull();
    expect(volumeOfServing('1 cup, shredded')).toBeNull();
    expect(volumeOfServing('100 g')).toBeNull();
  });

  it('handles "2 cup" and "2 cups", and never prints NaN', () => {
    const base = { kcal: 61, p: 3, c: 5, f: 3, unitSystem: 'us' as const, isLiquid: true };
    expect(foodResultLine({ ...base, serving: { label: '2 cups', grams: 488 } }).startsWith('2 cups · ')).toBe(true);
    expect(foodResultLine({ ...base, serving: { label: '2 cup', grams: 488 }, unitSystem: 'metric' }).startsWith('480 ml · ')).toBe(true);
    const missing = foodResultLine({ serving: { label: '1 cup', grams: 240 }, kcal: Number.NaN, p: Number.NaN, c: 1, f: 0, unitSystem: 'us' });
    expect(missing).not.toMatch(/NaN/);
    expect(missing).toBe('1 cup · C 2 · F 0');
  });

  it('a very long or odd fl oz label does not hang or match', () => {
    const t = Date.now();
    expect(volumeOfServing(`${'9'.repeat(5000)} fl oz`)).toBeNull();
    expect(volumeOfServing(`${' '.repeat(5000)}x fl oz`)).toBeNull();
    expect(Date.now() - t).toBeLessThan(500);
  });
});
