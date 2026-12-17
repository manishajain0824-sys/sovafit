import { describe, expect, it } from 'vitest';
import { barRects, chartSummary } from './chart';

const points = [{ label: 'Mon', value: 2 }, { label: 'Tue', value: 4 }, { label: 'Wed', value: 0 }];

describe('barRects', () => {
  it('scales to the tallest bar and shares the width', () => {
    expect(barRects(points, 90, 40)).toEqual([
      { x: 3, y: 20, width: 24, height: 20 },
      { x: 33, y: 0, width: 24, height: 40 },
      { x: 63, y: 40, width: 24, height: 0 },
    ]);
  });
  it('draws nothing tall when every value is zero', () => {
    expect(barRects([{ label: 'Mon', value: 0 }], 30, 40)[0]!.height).toBe(0);
  });
  it('handles no points', () => expect(barRects([], 90, 40)).toEqual([]));
});

describe('chartSummary', () => {
  it('says every value in words', () => expect(chartSummary('Workouts', points)).toBe('Workouts: Mon 2, Tue 4, Wed 0'));
  it('says when there is nothing', () => expect(chartSummary('Workouts', [])).toBe('Workouts: no data yet'));
});
