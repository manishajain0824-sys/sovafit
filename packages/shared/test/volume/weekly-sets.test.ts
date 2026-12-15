import { describe, expect, it } from 'vitest';
import { COVERAGE_GROUP_IDS } from '../../src/anatomy/exercise-muscles';
import { weeklySets, type SetEntry } from '../../src/volume/weekly-sets';

const bench = (day: string, sets: number): SetEntry => ({ day, sets, muscles: { primary: ['chest'], secondary: ['shoulders', 'triceps'] } });
const of = (rows: ReturnType<typeof weeklySets>, group: string) => rows.find((r) => r.group === group)!;

describe('weekly sets per muscle group', () => {
  it('counts primary 1 and secondary 0.5, with days trained', () => {
    const rows = weeklySets([bench('mon', 6), bench('thu', 5), bench('thu', 1)]);
    expect(of(rows, 'chest')).toEqual({ group: 'chest', sets: 12, days: 2, level: 'typical' });
    expect(of(rows, 'triceps')).toEqual({ group: 'triceps', sets: 6, days: 0, level: 'low' });
    expect(rows.map((r) => r.group)).toEqual([...COVERAGE_GROUP_IDS]);
  });

  it('averages over the weeks and marks high', () => {
    expect(of(weeklySets([bench('w1-mon', 22), bench('w2-mon', 22)], 2), 'chest')).toMatchObject({ sets: 22, days: 1, level: 'high' });
  });

  it('counts a group once per exercise, and nothing for zero sets', () => {
    const both: SetEntry = { day: 'mon', sets: 4, muscles: { primary: ['lats', 'middle back'], secondary: ['lats'] } };
    expect(of(weeklySets([both]), 'back').sets).toBe(4);
    expect(of(weeklySets([bench('mon', 0)]), 'chest')).toMatchObject({ sets: 0, days: 0 });
  });

  it("takes the coach's own band", () => {
    expect(of(weeklySets([bench('mon', 8)], 1, { chest: { low: 6, high: 7 } }), 'chest').level).toBe('high');
  });
});
