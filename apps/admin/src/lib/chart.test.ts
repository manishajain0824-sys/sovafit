import { describe, expect, it } from 'vitest';
import { barShares, chartSummary } from './chart';

const points = [{ label: 'Mon', value: 2 }, { label: 'Tue', value: 4 }, { label: 'Wed', value: 0 }];

describe('barShares', () => {
  it('scales to the tallest bar', () => expect(barShares(points)).toEqual([0.5, 1, 0]));
  it('draws nothing tall when every value is zero', () => expect(barShares([{ label: 'Mon', value: 0 }])).toEqual([0]));
  it('handles no points', () => expect(barShares([])).toEqual([]));
});

describe('chartSummary', () => {
  it('says every value in words', () => expect(chartSummary('Workouts', points)).toBe('Workouts: Mon 2, Tue 4, Wed 0'));
  it('says when there is nothing', () => expect(chartSummary('Workouts', [])).toBe('Workouts: no data yet'));
});
