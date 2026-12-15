import { describe, expect, it } from 'vitest';
import { BODY_REGIONS, type BodyRegionId } from '../../src/anatomy/muscles';
import { JOINT_LOADS } from '../../src/exercises/patterns';
import { COMMON_EXERCISES } from '../../src/exercises/popular';
import { CAUTION_LEVELS, CONTRAINDICATIONS, exerciseCautions } from '../../src/safety/contraindications';
import { LIBRARY } from '../exercises/fixtures/library';

const common = LIBRARY.filter((r) => COMMON_EXERCISES.includes(r.name));
const ex = (name: string) => {
  const found = LIBRARY.find((r) => r.name === name);
  if (!found) throw new Error(`no library exercise ${name}`);
  return found;
};
const flag = (region: BodyRegionId | null, extra: { status?: 'open' | 'resolved'; side?: 'L' | 'R' } = {}) => ({
  region,
  type: 'pain' as const,
  status: 'open' as const,
  ...extra,
});
const cautions = (name: string, region: BodyRegionId) => exerciseCautions(ex(name), [flag(region)]).cautions;

describe('contraindication table', () => {
  it('has signed-off rows with unique ids and every field, for every flag region', () => {
    expect(new Set(CONTRAINDICATIONS.map((r) => r.id)).size).toBe(CONTRAINDICATIONS.length);
    expect([...new Set(CONTRAINDICATIONS.map((r) => r.region))].sort()).toEqual(BODY_REGIONS.map((r) => r.id).sort());
    for (const r of CONTRAINDICATIONS) {
      expect(r, r.id).toMatchObject({ signedOff: true, reviewedBy: 'Luis', reviewedOn: '2026-12-14' });
      expect(CAUTION_LEVELS).toContain(r.level);
      expect(r.reason && r.swap && r.source, r.id).toBeTruthy();
    }
  });

  it('uses every joint load in some row', () => {
    expect(JOINT_LOADS.filter((l) => !CONTRAINDICATIONS.some((r) => r.loads?.includes(l)))).toEqual([]);
  });

  it.each(BODY_REGIONS.map((r) => r.id))('%s cautions at least one common exercise', (region) => {
    expect(common.some((e) => exerciseCautions(e, [flag(region)]).cautions.length > 0)).toBe(true);
  });

  it.each([
    ['Barbell Deadlift', 'lower_back', 'lower_back'],
    ['Good Morning', 'lower_back', 'lower_back'],
    ['Sit-Up', 'lower_back', 'lower_back'],
    ['One-Arm Kettlebell Swings', 'lower_back', 'lower_back-hinge'],
    ['Upright Barbell Row', 'shoulders', 'shoulders'],
    ['Standing Barbell Press Behind Neck', 'shoulders', 'shoulders'],
    ['Barbell Bench Press - Medium Grip', 'shoulders', 'shoulders-press'],
    ['Pushups', 'wrist', 'wrist'],
    ['EZ-Bar Skullcrusher', 'elbow', 'elbow'],
  ] as const)('%s with a %s flag', (name, region, rowId) => {
    expect(cautions(name, region).map((c) => c.rowId)).toContain(rowId);
  });

  it('says why, for either side', () => {
    for (const side of ['L', 'R'] as const) {
      const [c] = exerciseCautions(ex('Barbell Squat'), [flag('knee', { side })]).cautions;
      expect(c).toMatchObject({ rowId: 'knee', level: 'modify', matched: ['knee_flexion'], signedOff: true });
    }
  });

  it('says "not checked" for an exercise the rules do not know', () => {
    expect(exerciseCautions({ name: 'Something New' }, [flag('knee')])).toEqual({ checked: false, cautions: [] });
    expect(exerciseCautions(ex('Barbell Squat'), [flag('wrist')])).toEqual({ checked: true, cautions: [] });
  });

  it('ignores resolved flags and General flags', () => {
    expect(exerciseCautions(ex('Barbell Squat'), [flag('knee', { status: 'resolved' }), flag(null)]).cautions).toEqual([]);
  });
});
