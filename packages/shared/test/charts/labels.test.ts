import { describe, expect, it } from 'vitest';
import { placePointNumbers } from '../../src/charts/labels';

const at = (dots: { x: number; y: number }[], picked: number, extra: Partial<Parameters<typeof placePointNumbers>[0]> = {}) =>
  placePointNumbers({ dots, widths: dots.map(() => 17), picked, lines: [dots], left: 40, right: 340, ...extra });

describe('placePointNumbers', () => {
  it('writes every number above its dot on a gentle line', () => {
    const dots = [{ x: 100, y: 150 }, { x: 200, y: 140 }, { x: 300, y: 120 }];
    expect(at(dots, 2)).toEqual([{ x: 100, y: 137 }, { x: 200, y: 127 }, { x: 300, y: 107 }]);
  });

  it('moves a number off a steep line', () => {
    const dots = [{ x: 260, y: 200 }, { x: 285, y: 158 }, { x: 310, y: 116 }];
    const [first, second, last] = at(dots, 2);
    expect(first!.x).toBeLessThan(260);
    expect(second!.x).toBeLessThan(285);
    expect(last).toEqual({ x: 310, y: 103 });
  });

  it('keeps neighbours from touching', () => {
    const dots = [{ x: 100, y: 100 }, { x: 122, y: 100 }];
    const [a, b] = at(dots, 0);
    expect(a).toEqual({ x: 100, y: 87 });
    expect(b).not.toEqual({ x: 122, y: 87 });
  });

  it('hides a number with no clear place, but never the picked one', () => {
    const dots = [{ x: 100, y: 100 }, { x: 102, y: 100 }];
    const wall = [[{ x: 40, y: 60 }, { x: 340, y: 140 }], [{ x: 40, y: 140 }, { x: 340, y: 60 }]];
    const [other, picked] = at(dots, 1, { lines: wall, taken: [{ x0: 40, y0: 0, x1: 340, y1: 200 }] });
    expect(other).toBeNull();
    expect(picked).toEqual({ x: 102, y: 87 });
  });

  it('never writes past the left or right edge', () => {
    const [p] = at([{ x: 44, y: 100 }], 0, { lines: [[{ x: 44, y: 100 }, { x: 44, y: 20 }]] });
    expect(p!.x - 8.5).toBeGreaterThanOrEqual(40);
  });
});
