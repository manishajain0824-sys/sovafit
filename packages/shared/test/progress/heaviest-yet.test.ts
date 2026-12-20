import { describe, expect, it } from 'vitest';
import type { StrengthPoint } from '../../src/awards/strength-series';
import { heaviestSessions } from '../../src/progress/heaviest';

const pt = (date: string, set: [number, number]): StrengthPoint => ({
  date,
  e1rmKg: set[0] * (1 + set[1] / 30),
  bestSet: { weightKg: set[0], reps: set[1] },
  heaviestSet: { weightKg: set[0], reps: set[1] },
  logId: `log-${date}`,
  logName: 'Lower Body',
});
const tags = (points: StrengthPoint[], style: 'weight' | 'assisted' = 'weight') => heaviestSessions(points, style).map((s) => s.heaviestYet);

describe('heaviest yet follows the award PR rule (B7)', () => {
  it('the same weight with more reps is no new "Heaviest yet" (the first session keeps the tag)', () => {
    expect(tags([pt('2026-11-01', [60, 8]), pt('2026-11-08', [60, 9])])).toEqual([true, false]);
  });

  it('the same dumbbell in lb then kg (35 lb = 15.88 kg vs 16 kg) is not a new heaviest', () => {
    expect(tags([pt('2026-11-01', [15.876, 10]), pt('2026-11-08', [16, 10])])).toEqual([true, false]);
  });

  it('a real step (more than 0.25 kg) moves the tag', () => {
    expect(tags([pt('2026-11-01', [60, 8]), pt('2026-11-08', [62.5, 5])])).toEqual([false, true]);
  });

  it('assisted: clearly less help moves the tag, a rounding step does not', () => {
    expect(tags([pt('2026-11-01', [30, 8]), pt('2026-11-08', [20, 8])], 'assisted')).toEqual([false, true]);
    expect(tags([pt('2026-11-01', [20, 8]), pt('2026-11-08', [20.1, 8])], 'assisted')).toEqual([true, false]);
  });
});
