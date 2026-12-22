import { describe, expect, it } from 'vitest';
import { fullDatabaseLine, unitSystemOf } from './full-database-line';

const per = { kcal: 148, protein: 10, carbs: 0, fat: 10 };

describe('fullDatabaseLine', () => {
  it("uses the row's own first stored serving", () => {
    expect(fullDatabaseLine(per, [{ label: '1 oz', grams: 28.35 }, { label: '1 cup', grams: 240 }], 'us')).toBe('1 oz · 42 kcal · P 3 · C 0 · F 3');
  });
  it('falls back to per 100 g only when the row has no serving, never inventing one', () => {
    expect(fullDatabaseLine(per, [], 'us')).toBe('148 kcal · P 10 · C 0 · F 10 per 100 g');
  });
  it('shows a volume serving as ml for metric when the row is a drink', () => {
    expect(fullDatabaseLine(per, [{ label: '1 cup', grams: 240 }], 'metric', true)).toContain('240 ml');
    expect(fullDatabaseLine(per, [{ label: '1 cup', grams: 240 }], 'us', true)).toContain('1 cup');
  });
});

describe('unitSystemOf', () => {
  it('kg is metric, lb and unknown are US', () => {
    expect(unitSystemOf('kg')).toBe('metric');
    expect(unitSystemOf('lb')).toBe('us');
    expect(unitSystemOf(null)).toBe('us');
  });
});
