import { describe, expect, it } from 'vitest';
import type { WorkoutLogDoc } from '@caltracker/shared';
import { idsToAsk, mergePrefill, type Prefill } from './prefill-model';

const log = (...ids: string[]) => ({ blocks: [{ exercises: ids.map((exerciseId) => ({ exerciseId })) }] }) as unknown as WorkoutLogDoc;
const set = (kg: number) => ({ setType: 'normal' as const, actualReps: 8, actualWeightKg: kg, actualDurationS: null, actualDistanceM: null });
const prefill = (id: string, kg: number): Prefill => ({ lastTimes: { [id]: [set(kg)] }, progression: { [id]: { region: 'upper', primaryMuscles: [], flags: [], sessions: [] } } });

describe('last time for an exercise swapped in during the session', () => {
  it('asks once, for each exercise the page did not load', () => {
    expect(idsToAsk(log('a', 'b'), new Set(['a', 'b']))).toEqual([]);
    expect(idsToAsk(log('a', 'c', 'c'), new Set(['a', 'b']))).toEqual(['c']);
    expect(idsToAsk(null, new Set())).toEqual([]);
  });

  it('adds what was fetched; the page wins for its own', () => {
    const out = mergePrefill(prefill('a', 60), { lastTimes: { a: [set(1)], c: [set(40)] }, progression: prefill('c', 0).progression });
    expect(out.lastTimes.a?.[0]?.actualWeightKg).toBe(60);
    expect(out.lastTimes.c?.[0]?.actualWeightKg).toBe(40);
    expect(Object.keys(out.progression).sort()).toEqual(['a', 'c']);
  });
});
