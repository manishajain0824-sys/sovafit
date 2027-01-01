import { describe, expect, it } from 'vitest';
import type { WorkoutDoc } from '@caltracker/shared';
import { previewGroups } from './preview-model';

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const set = (n: number, over: Record<string, unknown> = {}) => ({
  id: u(n), setType: 'normal', targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: null, targetDurationS: null, targetDistanceM: null,
  targetInclinePct: null, targetLevel: null, toFailure: false, restSeconds: 90, note: null, ...over,
});
const ex = (n: number, name: string, sets: unknown[]) => ({
  id: u(n), exerciseId: u(n + 100), exerciseName: name, trackingType: 'weight_reps', note: 'Slow down', sets, substitutes: [],
});
const doc = {
  id: u(1), name: 'Upper', notes: null,
  sections: [{ id: u(50), name: 'Warm-up' }],
  blocks: [
    { id: u(60), sectionId: u(50), kind: 'straight', exercises: [ex(2, 'Band pull-apart', [set(3)])] },
    { id: u(61), sectionId: null, kind: 'straight', exercises: [ex(4, 'Bench press', [set(5), set(6, { setType: 'warmup', restSeconds: 0 })])] },
  ],
} as unknown as WorkoutDoc;

describe('previewGroups', () => {
  it('groups by section, in order, with set counts and notes', () => {
    const g = previewGroups(doc, { weight: 'lb', distance: 'mi' } as never);
    expect(g.map((x) => x.heading)).toEqual(['Warm-up', null]);
    const bench = g[1]!.blocks[0]!.exercises[0]!;
    expect(bench.name).toBe('Bench press');
    expect(bench.sets).toBe(2);
    expect(bench.note).toBe('Slow down');
    expect(bench.rest).toBe('Rest 1:30');
    expect(bench.spoken).toContain('warm-up');
  });
});

describe('previewGroups, AMRAP', () => {
  it('says the time, the name and the reps per round, never sets or rest', () => {
    const amrap = { ...doc, sections: [], blocks: [{ id: u(70), sectionId: null, kind: 'straight', amrap: { seconds: 1200, name: 'Cindy' }, exercises: [ex(7, 'Pull-up', [set(8, { targetRepsMin: 5, targetRepsMax: 5 })])] }] } as unknown as WorkoutDoc;
    const b = previewGroups(amrap, { weight: 'lb', distance: 'mi' } as never)[0]!.blocks[0]!;
    expect(b.amrap).toBe('AMRAP · 20 min · Cindy');
    expect(b.exercises[0]!.perRound).toBe('5 reps per round');
    expect(previewGroups(doc, { weight: 'lb', distance: 'mi' } as never)[0]!.blocks[0]!.amrap).toBeNull();
  });
});
