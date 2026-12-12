import { describe, expect, it } from 'vitest';
import { COVERAGE_GROUP_IDS, COVERAGE_GROUP_NAMES, MUSCLE_CHIP_MUSCLES, MUSCLE_IDS, coverageGroupOf, coverageGroupsOf } from '../../src/index';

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
