import { describe, expect, it } from 'vitest';
import { formatPlanMoney, headlineParts, priceColumns, safeContactUrl, sampleCoachingPlan, unitLabel } from '../src/coaching-plans';

let n = 0;
const doc = () => sampleCoachingPlan('Coach Test', () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`);

describe('coaching plans', () => {
  it('the sample has the reference packages, options and 12 prices with unique ids', () => {
    const d = doc();
    expect(d.packages.map((p) => [p.name, p.emphasis])).toEqual([['Essential', 'quiet'], ['Complete', 'outline'], ['Elite', 'glow']]);
    expect(d.options.map((o) => o.code)).toEqual(['1:1', '1:2']);
    expect(d.prices).toHaveLength(12);
    const ids = [...d.packages.map((p) => p.id), ...d.packages.flatMap((p) => p.features.map((f) => f.id)), ...d.options.map((o) => o.id)];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('collapses equal frequencies and splits Elite 1:1', () => {
    const d = doc();
    const cols = (name: string) => priceColumns(d.packages.find((p) => p.name === name)!, d).map((c) => [c.code, c.frequency, c.cents / 100]);
    expect(cols('Essential')).toEqual([['1:1', null, 60], ['1:2', null, 45]]);
    expect(cols('Elite')).toEqual([['1:1', '1× / week', 80], ['1:1', '2× / week', 75], ['1:2', null, 55]]);
  });

  it('labels, money, headline and links', () => {
    expect(unitLabel({ people: 1 })).toBe('per session');
    expect(unitLabel({ people: 2 })).toBe('per person per session');
    expect(formatPlanMoney(6000)).toBe('$60');
    expect(formatPlanMoney(6250)).toBe('$62.50');
    expect(headlineParts('Train · Eat · Progress')).toEqual(['Train', 'Eat', 'Progress']);
    expect(safeContactUrl('javascript:alert(1)')).toBeNull();
    expect(safeContactUrl('https://a.b')).toBe('https://a.b');
  });
});
