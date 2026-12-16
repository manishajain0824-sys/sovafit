import { describe, expect, it } from 'vitest';
import { springDone, springStep, type SpringState } from './spring';

const run = (from: number, to: number, dt: number) => {
  let s: SpringState = { x: from, v: 0 };
  let max = from;
  let t = 0;
  while (!springDone(s, to) && t < 3) {
    s = springStep(s, to, dt);
    max = Math.max(max, s.x);
    t += dt;
  }
  return { s, max, t };
};

describe('springStep', () => {
  it('settles on the target without overshooting, at 60 and 30 frames a second', () => {
    for (const dt of [1 / 60, 1 / 30]) {
      const r = run(0, 600, dt);
      expect(r.max).toBeLessThanOrEqual(600);
      expect(Math.abs(r.s.x - 600)).toBeLessThan(0.5);
      expect(r.t).toBeLessThan(1);
    }
  });

  it('moves backwards too and keeps an incoming velocity', () => {
    expect(run(600, 0, 1 / 60).s.x).toBeCloseTo(0, 0);
    expect(springStep({ x: 0, v: 500 }, 0, 1 / 60).x).toBeGreaterThan(0);
  });
});
