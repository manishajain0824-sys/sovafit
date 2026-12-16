import { describe, expect, it } from 'vitest';
import { COVERAGE_GROUP_IDS, programAnalytics } from '../../src/index';
import type { AnalyticsDoc, ExerciseMuscles } from '../../src/index';
import type { TrackingType } from '../../src/exercises/tracking';

let n = 0;
const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

type SetKind = 'normal' | 'warmup' | 'drop';
const ex = (exerciseId: string, sets: SetKind[], trackingType: TrackingType = 'weight_reps') => ({
  exerciseId,
  exerciseName: `Ex ${exerciseId}`,
  trackingType,
  sets: sets.map((setType) => ({ setType })),
});
type Ex = ReturnType<typeof ex>;
const doc = (
  id: string,
  blocks: Array<{ kind?: 'straight' | 'superset' | 'choice'; section?: string | null; exercises: Ex[] }>,
  sections: Array<{ id: string; name: string }> = [],
): AnalyticsDoc['doc'] =>
  ({
    id,
    name: `Workout ${id}`,
    sections,
    blocks: blocks.map((b) => ({ id: uid(), sectionId: b.section ?? null, kind: b.kind ?? 'straight', exercises: b.exercises })),
  }) as unknown as AnalyticsDoc['doc'];

const MUSCLES: Record<string, ExerciseMuscles> = {
  bench: { primary: ['chest'], secondary: ['triceps', 'shoulders'] },
  row: { primary: ['lats', 'middle back'], secondary: ['biceps'] },
  squat: { primary: ['quadriceps', 'glutes'], secondary: ['hamstrings'] },
  run: { primary: ['quadriceps'], secondary: [] },
  mystery: { primary: [], secondary: [] },
};

describe('programAnalytics', () => {
  it('counts every set of an exercise toward its primary muscles only', () => {
    const d = doc('a', [{ exercises: [ex('bench', ['normal', 'normal', 'warmup'])] }]);
    const r = programAnalytics({ scope: 'picked', docs: [{ doc: d, occurrences: 1 }], exerciseMuscles: MUSCLES });
    const g = (id: string) => r.groups.find((x) => x.id === id)!;
    expect(g('chest').volume).toEqual({ total: 3, working: 2, warmUp: 1, nonResistance: 0 });
    expect(g('triceps').volume.total).toBe(0);
    expect(g('shoulders').volume.total).toBe(0);
    expect(r.totals).toMatchObject({ workouts: 1, exercises: 1, sets: { total: 3, working: 2, warmUp: 1 } });
  });

  it('counts a multi-name primary once per group and each primary group fully', () => {
    const d = doc('a', [{ exercises: [ex('row', ['normal', 'normal'])] }, { exercises: [ex('squat', ['normal', 'drop', 'normal'])] }]);
    const r = programAnalytics({ scope: 'picked', docs: [{ doc: d, occurrences: 1 }], exerciseMuscles: MUSCLES });
    const v = (id: string) => r.groups.find((x) => x.id === id)!.volume.total;
    expect(v('back')).toBe(2);
    expect(v('quads')).toBe(3);
    expect(v('glutes')).toBe(3);
    expect(r.groups.find((x) => x.id === 'quads')!.volume.working).toBe(3);
  });

  it('treats a Warm-Up / Cool-down section as warm-up even for normal sets, and still counts the volume', () => {
    const sections = [
      { id: uid(), name: 'Warm-Up' },
      { id: uid(), name: 'Main' },
      { id: uid(), name: 'Cool-down' },
    ];
    const d = doc(
      'a',
      [
        { section: sections[0]!.id, exercises: [ex('bench', ['normal', 'normal'])] },
        { section: sections[1]!.id, exercises: [ex('bench', ['normal'])] },
        { section: sections[2]!.id, exercises: [ex('bench', ['normal'])] },
      ],
      sections,
    );
    const r = programAnalytics({ scope: 'picked', docs: [{ doc: d, occurrences: 1 }], exerciseMuscles: MUSCLES });
    expect(r.totals.sets).toEqual({ total: 4, working: 1, warmUp: 3, nonResistance: 0 });
    expect(r.groups.find((x) => x.id === 'chest')!.volume).toEqual({ total: 4, working: 1, warmUp: 3, nonResistance: 0 });
  });

  it('separates non-resistance (cardio, time, distance) sets, with warm-up taking precedence', () => {
    const d = doc('a', [
      { exercises: [ex('run', ['normal'], 'cardio_incline')] },
      { exercises: [ex('run', ['normal', 'warmup'], 'time')] },
      { exercises: [ex('bench', ['normal'], 'weight_reps')] },
    ]);
    const r = programAnalytics({ scope: 'picked', docs: [{ doc: d, occurrences: 1 }], exerciseMuscles: MUSCLES });
    expect(r.totals.sets).toEqual({ total: 4, working: 1, warmUp: 1, nonResistance: 2 });
  });

  it('counts a pick-one block once (its first option) and every superset exercise', () => {
    const d = doc('a', [
      { kind: 'choice', exercises: [ex('bench', ['normal']), ex('row', ['normal', 'normal'])] },
      { kind: 'superset', exercises: [ex('squat', ['normal']), ex('row', ['normal'])] },
    ]);
    const r = programAnalytics({ scope: 'picked', docs: [{ doc: d, occurrences: 1 }], exerciseMuscles: MUSCLES });
    expect(r.totals.exercises).toBe(3);
    expect(r.totals.sets.total).toBe(3);
    expect(r.coverage.targeted).toContain('chest');
  });

  it('weights by occurrences in a week, and ignores them for picked', () => {
    const d = doc('a', [{ exercises: [ex('bench', ['normal', 'normal'])] }]);
    const week = programAnalytics({ scope: 'week', docs: [{ doc: d, occurrences: 3 }], exerciseMuscles: MUSCLES });
    expect(week.totals.workouts).toBe(3);
    expect(week.totals.sets.total).toBe(6);
    expect(week.groups.find((x) => x.id === 'chest')!.volume.total).toBe(6);
    const picked = programAnalytics({ scope: 'picked', docs: [{ doc: d, occurrences: 3 }], exerciseMuscles: MUSCLES });
    expect(picked.totals.workouts).toBe(1);
    expect(picked.groups.find((x) => x.id === 'chest')!.volume.total).toBe(2);
  });

  it('averages group volume per week for a full program, keeping totals whole', () => {
    const d = doc('a', [{ exercises: [ex('bench', ['normal', 'normal', 'warmup'])] }]);
    const r = programAnalytics({ scope: 'full', weeks: 4, docs: [{ doc: d, occurrences: 8 }], exerciseMuscles: MUSCLES });
    expect(r.weeks).toBe(4);
    expect(r.totals.sets.total).toBe(24);
    expect(r.groups.find((x) => x.id === 'chest')!.volume).toEqual({ total: 6, working: 4, warmUp: 2, nonResistance: 0 });
  });

  it('treats a missing or bad weeks value as 1 and never divides by zero', () => {
    const d = doc('a', [{ exercises: [ex('bench', ['normal'])] }]);
    for (const weeks of [undefined, 0, -3, 0.4]) {
      const r = programAnalytics({ scope: 'full', weeks, docs: [{ doc: d, occurrences: 1 }], exerciseMuscles: MUSCLES });
      expect(r.groups.find((x) => x.id === 'chest')!.volume.total).toBe(1);
    }
    expect(programAnalytics({ scope: 'week', weeks: 5, docs: [{ doc: d, occurrences: 1 }], exerciseMuscles: MUSCLES }).weeks).toBe(1);
  });

  it('counts secondary muscles as targeted but adds no volume, and keeps the primary hit over a secondary one', () => {
    const d = doc('a', [{ exercises: [ex('bench', ['normal'])] }, { exercises: [ex('row', ['normal'])] }]);
    const muscles = { ...MUSCLES, row: { primary: ['lats'], secondary: ['chest', 'biceps'] } };
    const r = programAnalytics({ scope: 'picked', docs: [{ doc: d, occurrences: 1 }], exerciseMuscles: muscles });
    const tri = r.groups.find((x) => x.id === 'triceps')!;
    expect(tri.targeted).toBe(true);
    expect(tri.volume.total).toBe(0);
    expect(tri.hits).toEqual([expect.objectContaining({ exerciseId: 'bench', role: 'secondary' })]);
    const chest = r.groups.find((x) => x.id === 'chest')!;
    expect(chest.hits.map((h) => [h.exerciseId, h.role])).toEqual([
      ['bench', 'primary'],
      ['row', 'secondary'],
    ]);
  });

  it('makes targeted and missing exclusive and exhaustive, for any input', () => {
    const d1 = doc('a', [{ exercises: [ex('bench', ['normal'])] }]);
    const d2 = doc('b', [{ exercises: [ex('squat', ['normal']), ex('row', ['normal'])] }]);
    const cases = [
      [],
      [{ doc: d1, occurrences: 1 }],
      [
        { doc: d1, occurrences: 1 },
        { doc: d2, occurrences: 2 },
      ],
      [{ doc: d2, occurrences: 0 }],
    ];
    for (const docs of cases) {
      for (const scope of ['picked', 'week', 'full'] as const) {
        const { coverage, groups } = programAnalytics({ scope, docs, exerciseMuscles: MUSCLES });
        const t = new Set(coverage.targeted);
        const m = new Set(coverage.missing);
        expect([...t].filter((g) => m.has(g))).toEqual([]);
        expect([...coverage.targeted, ...coverage.missing].sort()).toEqual([...COVERAGE_GROUP_IDS].sort());
        expect(groups.map((g) => g.id)).toEqual([...COVERAGE_GROUP_IDS]);
        for (const g of groups) expect(g.targeted).toBe(t.has(g.id));
      }
    }
  });

  it('reports everything missing for no workouts', () => {
    const r = programAnalytics({ scope: 'week', docs: [], exerciseMuscles: MUSCLES });
    expect(r.coverage.targeted).toEqual([]);
    expect(r.coverage.missing).toEqual([...COVERAGE_GROUP_IDS]);
    expect(r.totals).toEqual({ workouts: 0, exercises: 0, sets: { total: 0, working: 0, warmUp: 0, nonResistance: 0 } });
  });

  it('adds untagged or unknown exercises to totals only, and lists them', () => {
    const d = doc('a', [{ exercises: [ex('mystery', ['normal'])] }, { exercises: [ex('ghost', ['normal'])] }]);
    const asMap = programAnalytics({ scope: 'picked', docs: [{ doc: d, occurrences: 1 }], exerciseMuscles: new Map(Object.entries(MUSCLES)) });
    const asRecord = programAnalytics({ scope: 'picked', docs: [{ doc: d, occurrences: 1 }], exerciseMuscles: MUSCLES });
    expect(asMap).toEqual(asRecord);
    expect(asMap.totals.sets.total).toBe(2);
    expect(asMap.untaggedExerciseIds.sort()).toEqual(['ghost', 'mystery']);
    expect(asMap.coverage.targeted).toEqual([]);
  });

  it('does not double-list one exercise used twice in a workout', () => {
    const d = doc('a', [{ exercises: [ex('bench', ['normal'])] }, { exercises: [ex('bench', ['normal'])] }]);
    const r = programAnalytics({ scope: 'picked', docs: [{ doc: d, occurrences: 1 }], exerciseMuscles: MUSCLES });
    const chest = r.groups.find((x) => x.id === 'chest')!;
    expect(chest.hits).toHaveLength(1);
    expect(chest.volume.total).toBe(2);
  });
});
