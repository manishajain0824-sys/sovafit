import { describe, expect, it } from 'vitest';
import type { Prescription, ProgressionSession } from '../../src/progression/progression';
import { REENTRY_GAP_DAYS, STALL_HINT, STALL_SESSIONS, reentrySuggestion, stallHint } from '../../src/progression/stall';
import { toKg } from '../../src/units/units';

const lb = (n: number) => toKg(n, 'lb');
const plan = (weightKg: number | null = null): Prescription => ({
  trackingType: 'weight_reps',
  sets: Array.from({ length: 3 }, () => ({ setType: 'normal' as const, repsMin: 8, repsMax: 10, weightKg })),
});
/** Three working sets of the same reps and weight; endedAt optional. */
const s = (reps: number, weightKg: number, endedAt: string | null = null): ProgressionSession => ({
  endedAt,
  sets: [0, 1, 2].map(() => ({ setType: 'normal' as const, completed: true, reps, weightKg })),
});
const NOW = new Date('2026-12-14T12:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86400000).toISOString();

describe('stallHint', () => {
  it('flags 3 sessions with the same weight and no more reps', () => {
    expect(stallHint([s(8, lb(100)), s(8, lb(100)), s(8, lb(100))], plan())).toBe(STALL_HINT);
  });
  it('flags a fall back (fewer reps) as no progress', () => {
    expect(stallHint([s(7, lb(100)), s(8, lb(100)), s(8, lb(100))], plan())).toBe(STALL_HINT);
  });
  it('is quiet when reps went up in the last session', () => {
    expect(stallHint([s(9, lb(100)), s(8, lb(100)), s(8, lb(100))], plan())).toBeNull();
  });
  it('is quiet when the weight went up in the middle session', () => {
    expect(stallHint([s(8, lb(105)), s(8, lb(105)), s(10, lb(100))], plan())).toBeNull();
  });
  it('needs 3 sessions', () => {
    expect(STALL_SESSIONS).toBe(3);
    expect(stallHint([s(8, lb(100)), s(8, lb(100))], plan())).toBeNull();
  });
  it('is quiet when the last session is at the top of the range (the weight goes up instead)', () => {
    expect(stallHint([s(10, lb(100)), s(10, lb(100)), s(10, lb(100))], plan())).toBeNull();
  });
  it('is quiet for no lifted weight, a coach-typed weight, or a lift without weight and reps', () => {
    const bodyweight = { sets: [0, 1, 2].map(() => ({ setType: 'normal' as const, completed: true, reps: 8, weightKg: null })) };
    expect(stallHint([bodyweight, bodyweight, bodyweight], plan())).toBeNull();
    expect(stallHint([s(8, lb(100)), s(8, lb(100)), s(8, lb(100))], plan(lb(100)))).toBeNull();
    expect(stallHint([s(8, lb(100)), s(8, lb(100)), s(8, lb(100))], { ...plan(), trackingType: 'time' })).toBeNull();
  });
});

describe('reentrySuggestion', () => {
  const run = (history: ProgressionSession[], units: 'lb' | 'kg' = 'lb') => reentrySuggestion(history, plan(), units, NOW);
  it('takes 10% off, on plates, after more than 3 weeks away', () => {
    expect(REENTRY_GAP_DAYS).toBe(21);
    const r = run([s(8, lb(100), daysAgo(22))]);
    expect(r).toMatchObject({ change: 'down', delta: -10 });
    expect(r!.weightKg).toBeCloseTo(lb(90), 6);
  });
  it('rounds to the plate step (135 lb -> 120 lb, 60 kg -> 55 kg)', () => {
    expect(run([s(8, lb(135), daysAgo(40))])!.weightKg).toBeCloseTo(lb(120), 6);
    expect(run([s(8, 60, daysAgo(40))], 'kg')!.weightKg).toBe(55);
  });
  it('is quiet at exactly 3 weeks or less, with no date, or with no history', () => {
    expect(run([s(8, lb(100), daysAgo(21))])).toBeNull();
    expect(run([s(8, lb(100), daysAgo(5))])).toBeNull();
    expect(run([s(8, lb(100))])).toBeNull();
    expect(run([])).toBeNull();
  });
  it('is quiet when the coach typed a weight, or the lift is too light to drop a plate', () => {
    expect(reentrySuggestion([s(8, lb(100), daysAgo(40))], plan(lb(100)), 'lb', NOW)).toBeNull();
    expect(run([s(8, lb(5), daysAgo(40))])).toBeNull();
  });
  it('uses only the most recent session date', () => {
    expect(run([s(8, lb(100), daysAgo(3)), s(8, lb(100), daysAgo(90))])).toBeNull();
  });
});
