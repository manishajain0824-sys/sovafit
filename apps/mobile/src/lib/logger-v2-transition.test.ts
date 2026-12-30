import { describe, expect, it } from 'vitest';
import {
  EDGE_RESISTANCE,
  FADE_MS,
  STEP_MAX_MS,
  STEP_MIN_MS,
  STEP_MS,
  dragOffset,
  finish,
  layerOpacity,
  layerX,
  layerXRange,
  positionAt,
  moveMs,
  drawnLayers,
  settled,
  shiftAt,
  startMove,
  withPeeks,
  type Scene,
} from './logger-v2-transition';

const W = 400;
const xs = (s: Scene, now: number, drag = 0) => Object.fromEntries(s.layers.map((l) => [l.key, Math.round(layerX(l.slot, shiftAt(s, now), W, drag))]));

describe('logger v2 step transition: Next / Prev', () => {
  it('Next: the shown step slides out left while the new one comes in from the right, side by side', () => {
    const s = startMove(settled('A1'), positionAt(settled('A1'), 1000), 0, 'A2', 1, W, false, 1000);
    expect(xs(s, 1000)).toEqual({ A1: 0, A2: 400 });
    expect(xs(s, 1000 + s.ms)).toEqual({ A1: -400, A2: 0 });
    const mid = xs(s, 1000 + s.ms / 2);
    expect(mid.A2 - mid.A1).toBe(400);
    expect(s.ms).toBe(STEP_MS);
  });
  it('Prev: the other way', () => {
    const s = startMove(settled('A2'), positionAt(settled('A2'), 0), 0, 'A1', -1, W, false, 0);
    expect(xs(s, 0)).toEqual({ A2: 0, A1: -400 });
    expect(xs(s, s.ms)).toEqual({ A2: 400, A1: 0 });
  });
  it('the component’s interpolation range is the same maths (start → end)', () => {
    const s = startMove(settled('A1'), positionAt(settled('A1'), 0), 0, 'A2', 1, W, false, 0);
    for (const l of s.layers) expect(layerXRange(l.slot, s.t0, W)).toEqual([layerX(l.slot, s.t0, W), layerX(l.slot, 0, W)]);
  });
  it('the move ends with only the target', () => {
    const s = startMove(settled('A1'), positionAt(settled('A1'), 0), 0, 'A2', 1, W, false, 0);
    expect(finish(s)).toEqual(settled('A2'));
  });
});

describe('logger v2 step transition: interrupted moves never snap', () => {
  it('Next twice: every layer starts the second move exactly where it is; the step coming in keeps coming in', () => {
    const one = startMove(settled('A1'), positionAt(settled('A1'), 0), 0, 'A2', 1, W, false, 0);
    const now = one.ms * 0.3;
    const before = xs(one, now);
    const two = startMove(one, positionAt(one, now), 0, 'B1', 1, W, false, now);
    const after = xs(two, now);
    expect(after.A2).toBe(before.A2);
    // A1 is still on screen 30% through (eased): it must be kept, exactly where it was.
    expect(before.A1).toBeGreaterThan(-400);
    expect(after).toHaveProperty('A1', before.A1);
    expect(after.B1).toBe(before.A2 + 400);
    expect(xs(two, now + two.ms)).toMatchObject({ A2: -400, B1: 0 });
    expect(two.ms).toBeLessThanOrEqual(STEP_MAX_MS);
  });
  it('Next then Prev mid-move: the step going out is reused as the target and turns back', () => {
    const one = startMove(settled('A1'), positionAt(settled('A1'), 0), 0, 'A2', 1, W, false, 0);
    const now = one.ms * 0.25;
    const before = xs(one, now);
    const back = startMove(one, positionAt(one, now), 0, 'A1', -1, W, false, now);
    expect(back.layers.filter((l) => l.key === 'A1')).toHaveLength(1);
    expect(xs(back, now)).toEqual(before);
    expect(xs(back, now + back.ms)).toEqual({ A1: 0, A2: 400 });
  });
  it('Next then a swipe (the finger on top of a move in progress): continuous too', () => {
    const one = startMove(settled('A1'), positionAt(settled('A1'), 0), 0, 'A2', 1, W, false, 0);
    const now = one.ms * 0.5;
    const before = xs(one, now, -60);
    const two = startMove(one, positionAt(one, now), -60, 'B1', 1, W, false, now);
    const after = xs(two, now);
    expect(after.A2).toBe(before.A2);
  });
  it('a finished move clears the old steps', () => {
    const one = startMove(settled('A1'), positionAt(settled('A1'), 0), 0, 'A2', 1, W, false, 0);
    const two = startMove(one, positionAt(one, one.ms * 0.5), 0, 'B1', 1, W, false, one.ms * 0.5);
    expect(finish(two).layers.map((l) => l.key)).toEqual(['B1']);
  });
});

describe('logger v2 step transition: swipes', () => {
  it('while dragging, both neighbours are drawn beside the step (no blank side)', () => {
    const s = withPeeks(settled('A2'), 'A1', 'B1');
    expect(xs(s, 0, -100)).toEqual({ A1: -500, A2: -100, B1: 300 });
  });
  it('on release the drawn neighbour is the target and continues from where the finger left it', () => {
    const peeking = withPeeks(settled('A2'), 'A1', 'B1');
    const before = xs(peeking, 0, -100);
    const s = startMove(peeking, positionAt(peeking, 0), -100, 'B1', 1, W, false, 0);
    expect(s.layers.filter((l) => l.key === 'B1')).toHaveLength(1);
    const after = xs(s, 0);
    expect(after.A2).toBe(before.A2);
    expect(after.B1).toBe(before.B1);
    expect(xs(s, s.ms)).toMatchObject({ A2: -400, B1: 0 });
    expect(s.ms).toBe(Math.round(STEP_MS * 0.75));
  });
  it('a button tap during a spring-back starts from where the spring is (read back), not from rest', () => {
    const peeking = withPeeks(settled('A2'), 'A1', 'B1');
    const springNow = -50;
    const before = xs(peeking, 0, springNow);
    const s = startMove(peeking, positionAt(peeking, 0), springNow, 'B1', 1, W, false, 0);
    expect(xs(s, 0)).toMatchObject({ A2: before.A2, B1: before.B1 });
  });
  it('the body follows the finger, and only gives a little at an end', () => {
    expect(dragOffset(-80, true, true)).toBe(-80);
    expect(dragOffset(80, false, true)).toBe(80 * EDGE_RESISTANCE);
    expect(dragOffset(-80, true, false)).toBe(-80 * EDGE_RESISTANCE);
  });
});

describe('logger v2 step transition: timing and Reduce Motion', () => {
  it('about 380 ms for a full move; scaled for what is left; within 260–520 ms', () => {
    expect(STEP_MS).toBeGreaterThanOrEqual(340);
    expect(STEP_MS).toBeLessThanOrEqual(420);
    expect(moveMs(1, false)).toBe(STEP_MS);
    expect(moveMs(0.1, false)).toBe(STEP_MIN_MS);
    expect(moveMs(-1.9, false)).toBe(STEP_MAX_MS);
  });
  it('Reduce Motion: no movement, a short cross-fade', () => {
    const s = startMove(settled('A1'), positionAt(settled('A1'), 0), 0, 'A2', 1, W, true, 0);
    expect(s.ms).toBe(FADE_MS);
    expect(s.t0).toBe(0);
    const a1 = s.layers.find((l) => l.key === 'A1')!;
    const a2 = s.layers.find((l) => l.key === 'A2')!;
    expect([layerOpacity(a1, 0), layerOpacity(a1, 1)]).toEqual([1, 0]);
    expect([layerOpacity(a2, 0), layerOpacity(a2, 1)]).toEqual([0, 1]);
  });
  it('Reduce Motion interrupted: each step keeps its opacity now', () => {
    const one = startMove(settled('A1'), positionAt(settled('A1'), 0), 0, 'A2', 1, W, true, 0);
    const now = one.ms * 0.5;
    const two = startMove(one, positionAt(one, now), 0, 'B1', 1, W, true, now);
    const a2 = two.layers.find((l) => l.key === 'A2')!;
    const p = 1 - Math.pow(0.5, 3);
    expect(a2.fadeFrom).toBeCloseTo(p);
    expect(a2.fadeTo).toBe(0);
    expect(two.layers.find((l) => l.key === 'B1')).toMatchObject({ fadeFrom: 0, fadeTo: 1 });
  });
});

describe('drawnLayers: never two layers of one step (the step is the React key)', () => {
  const same = (a: string, b: string) => a === b;
  const moving = startMove(settled('r1'), { t: 0, p: 1 }, 0, 'r2', 1, 390, false);

  it('the shown step is last and draws the step on screen', () => {
    expect(drawnLayers(moving, 'r2', same).map((d) => [d.stop, d.live])).toEqual([['r1', false], ['r2', true]]);
  });

  it('the log changed mid-move and the step on screen is now the one going out: drawn once', () => {
    expect(drawnLayers(moving, 'r1', same).map((d) => [d.stop, d.live])).toEqual([['r1', true]]);
  });
});
