// The side numbers and point labels of the coach's client charts (approved drawing-v1, 29 Dec 2026).

import type { Units } from '../units/units';

const STEPS = [1, 2, 4, 5, 10, 20, 25, 50];

/** 1, 2, 4, 5, 10, 20, 25, 50, then the same times 100, 10 000 … */
function* steps(): Generator<number> {
  for (let scale = 1; ; scale *= 100) for (const s of STEPS) yield s * scale;
}

/** Weight: three side numbers, a step or more of room below and above the data, never below zero. */
export function weightAxis(values: readonly number[], units: Units): [number, number, number] {
  const step = units === 'kg' ? 5 : 10;
  const lo = Math.max(Math.floor(Math.min(...values) / step) * step - step, 0);
  const hi = Math.ceil(Math.max(...values) / step) * step + step;
  const half = Math.max(Math.ceil((hi - lo) / step / 4), 1) * 2 * step;
  return [lo, lo + half, lo + 2 * half];
}

/** Reps: bars start at 0; the top number is above the most reps, with one number halfway. */
export function repsAxis(values: readonly number[]): [number, number, number] {
  const max = Math.max(...values, 0);
  for (const half of steps()) if (half * 2 > max) return [0, half, half * 2];
  return [0, 1, 2];
}

/** Evenly spaced round side numbers holding every value, at most 5 of them (Strength). */
export function evenAxis(values: readonly number[]): number[] {
  const min = Math.min(...values);
  const max = Math.max(...values);
  for (const step of steps()) {
    let lo = Math.floor(min / step) * step;
    let hi = Math.ceil(max / step) * step;
    if (lo === hi) {
      lo = Math.max(lo - step, 0);
      hi += step;
    }
    const n = Math.round((hi - lo) / step);
    if (n <= 4) return Array.from({ length: n + 1 }, (_, i) => lo + i * step);
  }
  return [];
}

/** Whether every point has room for its own number: no two neighbours closer than `minGap` (else only the picked one). */
export function pointNumbersFit(xs: readonly number[], minGap: number): boolean {
  return xs.every((x, i) => i === 0 || x - xs[i - 1]! >= minGap);
}
