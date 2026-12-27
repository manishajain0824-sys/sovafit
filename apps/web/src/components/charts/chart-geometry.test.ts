import { describe, expect, it } from 'vitest';
import { calloutBox, leftPadFor, nearestIndex, niceTicks, splitPointLabel, textWidth, TIP_BAND } from './chart-geometry';

describe('textWidth', () => {
  it('grows with the text and the font size', () => {
    expect(textWidth('49.9 mL/kg/min', 12)).toBeGreaterThan(textWidth('50 kg', 12));
    expect(textWidth('50 kg', 13)).toBeGreaterThan(textWidth('50 kg', 12));
  });
});

describe('leftPadFor', () => {
  it('leaves room for a long unit label (the "5 mL/kg/min" cut off on a phone)', () => {
    const pad = leftPadFor(['49.9 mL/kg/min', '45.2 mL/kg/min'], 13, 358);
    expect(pad).toBeGreaterThanOrEqual(textWidth('49.9 mL/kg/min', 13) + 8);
  });
  it('keeps a small pad for short labels', () => {
    expect(leftPadFor(['80 kg'], 12, 640)).toBeLessThan(64);
    expect(leftPadFor(['80 kg'], 12, 640)).toBeGreaterThanOrEqual(40);
  });
  it('never takes more than 40% of a narrow chart', () => {
    expect(leftPadFor(['a very very long label indeed here'], 12, 200)).toBe(80);
  });
});

describe('splitPointLabel', () => {
  it('splits "date: value" into its parts', () => {
    expect(splitPointLabel('6 Dec: 49.9 mL/kg/min')).toEqual({ date: '6 Dec', value: '49.9 mL/kg/min' });
    expect(splitPointLabel('3 Nov: 116.7 kg (100 kg × 5)')).toEqual({ date: '3 Nov', value: '116.7 kg (100 kg × 5)' });
  });
  it('keeps a label without a date as the value', () => {
    expect(splitPointLabel('49.9')).toEqual({ date: '', value: '49.9' });
  });
});

describe('calloutBox', () => {
  const area = { left: 60, right: 340, top: 4 };
  it('sits in the band above the plot, centred on the point', () => {
    expect(calloutBox(200, 80, 44, area)).toEqual({ x: 160, y: 4, width: 80, height: 44 });
  });
  it('stays inside the plot’s width at either end', () => {
    expect(calloutBox(62, 80, 44, area).x).toBe(60);
    const right = calloutBox(338, 80, 44, area);
    expect(right.x + right.width).toBe(340);
  });
  it('is never taller than the band it sits in', () => {
    expect(44 + 4).toBeLessThanOrEqual(TIP_BAND);
  });
});

describe('niceTicks', () => {
  it('gives five round values that hold the range with a little room', () => {
    expect(niceTicks(15, 25)).toEqual([10, 15, 20, 25, 30]);
    expect(niceTicks(60, 128.2)).toEqual([50, 75, 100, 125, 150]);
    expect(niceTicks(90, 128.2)).toEqual([75, 90, 105, 120, 135]);
    expect(niceTicks(200, 1220)).toEqual([0, 500, 1000, 1500, 2000]);
  });
  it('never puts a value on the top or bottom line', () => {
    for (const [lo, hi] of [[20, 40], [0.5, 3], [97.5, 100], [42, 42.5]] as const) {
      const t = niceTicks(lo, hi);
      expect(t).toHaveLength(5);
      expect(t[0]!).toBeLessThan(lo);
      expect(t[4]!).toBeGreaterThan(hi);
    }
  });
  it('one flat value sits mid-chart, and nothing goes below zero', () => {
    expect(niceTicks(100, 100)).toEqual([95, 97.5, 100, 102.5, 105]);
    expect(niceTicks(0, 20)[0]).toBe(0);
    expect(niceTicks(0, 0, 1)).toEqual([0, 1, 2, 3, 4]);
  });
  it('keeps steps at or above the smallest one asked for', () => {
    const t = niceTicks(20, 21, 1);
    expect(t[1]! - t[0]!).toBeGreaterThanOrEqual(1);
  });
});

describe('nearestIndex: a tap picks the nearest dot', () => {
  // Nine weekly slots on a 270 px chart, dots in the middle of their slots; the eighth week has no dot.
  const slots = [0, 1, 2, 3, 4, 5, 6, 8].map((i) => ((i + 0.5) / 9) * 270);

  it('a tap anywhere in a slot picks that slot\'s dot', () => {
    expect(nearestIndex(slots, 2)).toBe(0);
    expect(nearestIndex(slots, 29)).toBe(0);
    expect(nearestIndex(slots, 31)).toBe(1);
    expect(nearestIndex(slots, 100)).toBe(3);
    expect(nearestIndex(slots, 269)).toBe(7);
  });

  it('a tap in the empty week goes to the nearer neighbour; outside the chart to the end dot', () => {
    expect(nearestIndex(slots, 215)).toBe(6); // early in the empty week: the week before
    expect(nearestIndex(slots, 235)).toBe(7); // late in it: the week after
    expect(nearestIndex(slots, -40)).toBe(0);
    expect(nearestIndex(slots, 900)).toBe(7);
  });

  it('exactly between two dots keeps the earlier one; no dots is -1', () => {
    expect(nearestIndex([10, 30], 20)).toBe(0);
    expect(nearestIndex([], 20)).toBe(-1);
  });
});
