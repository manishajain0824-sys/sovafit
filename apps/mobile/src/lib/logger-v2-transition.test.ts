import { describe, expect, it } from 'vitest';
import { EDGE_RESISTANCE, STEP_MIN_MS, STEP_MS, FADE_MS, dragOffset, startProgress, stepOffsets, transitionMs } from './logger-v2-transition';

describe('logger v2 step transition', () => {
  it('a button starts the move from the beginning; a swipe from where the finger left it', () => {
    expect(startProgress(0, 400)).toBe(0);
    expect(startProgress(-100, 400)).toBe(0.25);
    expect(startProgress(150, 400)).toBe(0.375);
    expect(startProgress(-600, 400)).toBe(0.9);
    expect(startProgress(-100, 0)).toBe(0);
  });
  it('about 240 ms for a full move, less for what is left of a swipe, never under 120 ms', () => {
    expect(transitionMs(0, false)).toBe(STEP_MS);
    expect(STEP_MS).toBeGreaterThanOrEqual(220);
    expect(STEP_MS).toBeLessThanOrEqual(260);
    expect(transitionMs(0.25, false)).toBe(180);
    expect(transitionMs(0.9, false)).toBe(STEP_MIN_MS);
  });
  it('Reduce Motion: a short cross-fade', () => {
    expect(transitionMs(0, true)).toBe(FADE_MS);
    expect(transitionMs(0.5, true)).toBe(FADE_MS);
  });
  it('the two steps always sit side by side (no gap, no overlap), moving by direction', () => {
    for (const p of [0, 0.25, 0.5, 1]) {
      const n = stepOffsets(p, 1, 400);
      expect(n.next - n.old).toBeCloseTo(400);
      const b = stepOffsets(p, -1, 400);
      expect(b.old - b.next).toBeCloseTo(400);
    }
    expect(stepOffsets(0, 1, 400)).toEqual({ old: -0, next: 400 });
    expect(stepOffsets(1, 1, 400)).toEqual({ old: -400, next: 0 });
    expect(stepOffsets(1, -1, 400)).toEqual({ old: 400, next: -0 });
  });
  it('a finished swipe continues exactly from where the finger left the body', () => {
    const dx = -100;
    const p = startProgress(dx, 400);
    expect(stepOffsets(p, 1, 400).old).toBeCloseTo(dx);
  });
  it('the body follows the finger, and only gives a little at an end', () => {
    expect(dragOffset(-80, true, true)).toBe(-80);
    expect(dragOffset(80, false, true)).toBe(80 * EDGE_RESISTANCE);
    expect(dragOffset(-80, true, false)).toBe(-80 * EDGE_RESISTANCE);
  });
});
