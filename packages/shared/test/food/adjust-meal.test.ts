import { describe, expect, it } from 'vitest';
import { PORTION_PILLS, adjustedRows, portionLabel, stepPortion } from '../../src/food/adjust-meal';
import type { LoggedItem } from '../../src/food/recent-foods';

const it1 = (id: string, quantity: number, kcal: number): LoggedItem => ({
  id, versionId: `v${id}`, mealId: 'm', position: 0, foodId: id, name: id, servingLabel: 'g', quantity, kcal,
  protein: 2, carbs: 4, fat: 6, eatenOn: '2026-12-16', eatenAt: '2026-12-16T08:00:00Z',
});

describe('adjust a saved meal', () => {
  it('offers half, one, one and a half and two', () => {
    expect(PORTION_PILLS).toEqual([0.5, 1, 1.5, 2]);
  });
  it('labels a portion', () => {
    expect(portionLabel(0.5)).toBe('½');
    expect(portionLabel(1)).toBe('1');
    expect(portionLabel(1.5)).toBe('1½');
    expect(portionLabel(2)).toBe('2');
    expect(portionLabel(2.5)).toBe('2½');
    expect(portionLabel(3)).toBe('3');
  });
  it('steps by a half within 0.5 to 20', () => {
    expect(stepPortion(1, 1)).toBe(1.5);
    expect(stepPortion(1, -1)).toBe(0.5);
    expect(stepPortion(0.5, -1)).toBe(0.5);
    expect(stepPortion(20, 1)).toBe(20);
  });
  it('scales every food by the portion and keeps ticks (false = left out)', () => {
    const rows = adjustedRows([it1('a', 100, 80), it1('b', 1, 70)], { b: false }, 0.5);
    expect(rows.map((r) => [r.item.id, r.on, r.quantity])).toEqual([['a', true, 50], ['b', false, 0.5]]);
  });
});
