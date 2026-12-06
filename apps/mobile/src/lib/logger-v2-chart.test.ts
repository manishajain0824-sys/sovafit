import { describe, expect, it } from 'vitest';
import { historyChart } from './logger-v2-chart';

const s = (setType: 'normal' | 'warmup' | 'drop', w: number | null, reps: number | null) => ({ setType, actualWeightKg: w, actualReps: reps, actualDurationS: null, actualDistanceM: null });
const same = (kg: number) => kg;

describe('History chart', () => {
  it('one bar per working set and drop (warm-ups left out), the top set marked, labels under', () => {
    const c = historyChart([s('warmup', 20, 10), s('normal', 60, 10), s('normal', 70, 8), s('drop', 50, 8)], same, false, 2)!;
    expect(c.bars.map((b) => b.under)).toEqual(['Set 1', 'Set 2', '↓ Drop']);
    expect(c.bars.map((b) => b.label)).toEqual(['60', '70', '50']);
    expect(c.bars.map((b) => b.top)).toEqual([false, true, false]);
    // Heavier is taller; reps share the right scale.
    expect(c.bars[1].height).toBeGreaterThan(c.bars[0].height);
    expect(c.bars[0].repsY).toBeLessThan(c.bars[1].repsY);
    expect(c.weightTicks).toHaveLength(3);
  });
  it('bodyweight: added weight as +N, none as BW, and no weight scale without any', () => {
    const c = historyChart([s('normal', null, 12), s('normal', 5, 10)], same, true, 1)!;
    expect(c.bars.map((b) => b.label)).toEqual(['BW', '+5']);
    const none = historyChart([s('normal', null, 12)], same, true, 0)!;
    expect(none.hasWeight).toBe(false);
    expect(none.weightTicks).toEqual([]);
  });
  it('nothing to draw: null', () => {
    expect(historyChart([], same, false, null)).toBeNull();
    expect(historyChart([s('warmup', 20, 10)], same, false, null)).toBeNull();
  });
  it('stays inside the chart', () => {
    const c = historyChart([s('normal', 200, 30), s('normal', 0, 0)], same, false, 0)!;
    for (const b of c.bars) {
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.y + b.height).toBeCloseTo(c.base);
      expect(b.repsY).toBeLessThanOrEqual(c.base);
      expect(b.x).toBeGreaterThan(c.left);
      expect(b.x).toBeLessThan(c.right);
    }
  });
});
