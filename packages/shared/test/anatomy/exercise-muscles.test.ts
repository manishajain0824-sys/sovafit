import { describe, expect, it } from 'vitest';
import { COVERAGE_GROUP_CHIP, LIBRARY_MUSCLE_NAMES, cleanMuscleEdit, mergeExerciseMuscles, COVERAGE_GROUP_IDS, COVERAGE_GROUP_NAMES, MUSCLE_CHIP_MUSCLES, MUSCLE_IDS, coverageGroupOf, coverageGroupRegions, coverageGroupsOf, programAnalytics, type WorkoutDoc } from '../../src/index';

describe('coverage groups', () => {
  it('keeps about 14 groups, each named', () => {
    expect(COVERAGE_GROUP_IDS).toHaveLength(14);
    for (const id of COVERAGE_GROUP_IDS) expect(COVERAGE_GROUP_NAMES[id]).toBeTruthy();
  });

  it('maps every library muscle name the filter chips know', () => {
    for (const names of Object.values(MUSCLE_CHIP_MUSCLES)) {
      for (const n of names) expect(coverageGroupOf(n), n).not.toBeNull();
    }
  });

  it('maps every anatomy region', () => {
    for (const id of MUSCLE_IDS) expect(coverageGroupOf(id), id).not.toBeNull();
  });

  it('reaches every group from some library name', () => {
    const reached = new Set(Object.values(MUSCLE_CHIP_MUSCLES).flat().map((n) => coverageGroupOf(n)));
    for (const g of COVERAGE_GROUP_IDS) expect(reached.has(g), g).toBe(true);
  });

  it('merges names that share an area', () => {
    expect(coverageGroupOf('lats')).toBe('back');
    expect(coverageGroupOf('Middle Back ')).toBe('back');
    expect(coverageGroupOf('adductors')).toBe('hips');
    expect(coverageGroupOf('abductors')).toBe('hips');
    expect(coverageGroupOf('abdominals')).toBe('core');
    expect(coverageGroupOf('quadriceps')).toBe('quads');
  });

  it('returns null for unknown names, including object prototype keys', () => {
    expect(coverageGroupOf('wings')).toBeNull();
    expect(coverageGroupOf('constructor')).toBeNull();
    expect(coverageGroupOf('')).toBeNull();
  });

  it('lists groups once each in body order and skips unknown tags', () => {
    expect(coverageGroupsOf(['abductors', 'adductors', 'chest', 'nope'])).toEqual(['chest', 'hips']);
  });
});

describe('coverage group regions and picker chips', () => {
  it('gives every body-map region to exactly one group, and every group at least one region', () => {
    const all = COVERAGE_GROUP_IDS.flatMap((g) => coverageGroupRegions(g));
    expect([...all].sort()).toEqual([...MUSCLE_IDS].sort());
    for (const g of COVERAGE_GROUP_IDS) {
      expect(coverageGroupRegions(g).length).toBeGreaterThan(0);
      for (const r of coverageGroupRegions(g)) expect(coverageGroupOf(r)).toBe(g);
    }
  });

  it('points every group at a picker chip that lists one of its muscles', () => {
    for (const g of COVERAGE_GROUP_IDS) expect(MUSCLE_CHIP_MUSCLES[COVERAGE_GROUP_CHIP[g]].some((m) => coverageGroupOf(m) === g)).toBe(true);
  });
});

describe('muscle overrides (planner muscle editing)', () => {
  const base = { primary: ['chest'], secondary: ['triceps'] };

  it('has the library names the database check allows (the same 17 as the coverage mapping)', () => {
    expect([...LIBRARY_MUSCLE_NAMES]).toEqual([...LIBRARY_MUSCLE_NAMES].sort());
    expect(LIBRARY_MUSCLE_NAMES).toHaveLength(17);
    for (const name of LIBRARY_MUSCLE_NAMES) expect(coverageGroupOf(name), name).not.toBeNull();
  });

  it('uses the override before the built-in value', () => {
    expect(mergeExerciseMuscles(base, { primary: ['quadriceps'], secondary: ['glutes'] })).toEqual({ primary: ['quadriceps'], secondary: ['glutes'] });
  });

  it('keeps an empty override list: it is the coach\'s answer, not "not overridden"', () => {
    expect(mergeExerciseMuscles(base, { primary: ['lats'], secondary: [] })).toEqual({ primary: ['lats'], secondary: [] });
  });

  it('falls back to the built-in value when there is no override, or either list is null', () => {
    expect(mergeExerciseMuscles(base, null)).toEqual(base);
    expect(mergeExerciseMuscles(base, undefined)).toEqual(base);
    expect(mergeExerciseMuscles(base, { primary: null, secondary: null })).toEqual(base);
    expect(mergeExerciseMuscles(base, { primary: ['lats'], secondary: null })).toEqual(base);
  });

  it('cleans an edit: library names only, no duplicates, a muscle is never both primary and secondary', () => {
    expect(cleanMuscleEdit({ primary: ['Chest', 'chest', 'wings'], secondary: ['chest', 'triceps', 'triceps'] })).toEqual({
      primary: ['chest'],
      secondary: ['triceps'],
    });
  });

  it('coverage follows the override: the old group goes Missing, the new one Targeted', () => {
    const doc = {
      id: 'w1',
      name: 'Push',
      sections: [],
      blocks: [{ id: 'b', sectionId: null, kind: 'straight', exercises: [{ exerciseId: 'ex', exerciseName: 'Move', trackingType: 'weight_reps', sets: [{ id: 's', setType: 'normal' }] }] }],
    } as unknown as WorkoutDoc;
    const run = (m: { primary: readonly string[]; secondary: readonly string[] }) =>
      programAnalytics({ scope: 'picked', docs: [{ doc, occurrences: 1 }], exerciseMuscles: { ex: m } }).coverage;
    expect(run(mergeExerciseMuscles(base, null)).targeted).toEqual(['chest', 'triceps']);
    const after = run(mergeExerciseMuscles(base, { primary: ['quadriceps'], secondary: [] }));
    expect(after.targeted).toEqual(['quads']);
    expect(after.missing).toContain('chest');
  });
});
