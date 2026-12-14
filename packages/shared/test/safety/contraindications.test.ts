import { describe, expect, it } from 'vitest';
import { BODY_REGIONS, type BodyRegionId } from '../../src/anatomy/muscles';
import { COMMON_EXERCISES } from '../../src/exercises/popular';
import { CONTRAINDICATIONS, exerciseCautions } from '../../src/safety/contraindications';
import { LIBRARY } from '../exercises/fixtures/library';

const common = LIBRARY.filter((r) => COMMON_EXERCISES.includes(r.name));
const ex = (name: string) => LIBRARY.find((r) => r.name === name)!;
const flag = (region: BodyRegionId | null, extra: { status?: 'open' | 'resolved'; side?: 'L' | 'R' } = {}) => ({
  region,
  type: 'pain' as const,
  status: 'open' as const,
  ...extra,
});

describe('contraindication table', () => {
  it('has one unsigned row for every flag region', () => {
    expect(Object.keys(CONTRAINDICATIONS).sort()).toEqual(BODY_REGIONS.map((r) => r.id).sort());
    expect(Object.values(CONTRAINDICATIONS).every((r) => !r.signedOff)).toBe(true);
  });

  it.each(BODY_REGIONS.map((r) => r.id))('%s cautions at least one common exercise', (region) => {
    expect(common.some((e) => exerciseCautions(e, [flag(region)]).length > 0)).toBe(true);
  });

  it('says why, for either side', () => {
    for (const side of ['L', 'R'] as const) {
      const [caution] = exerciseCautions(ex('Barbell Squat'), [flag('knee', { side })]);
      expect(caution).toMatchObject({ reasons: ['knee_flexion'], signedOff: false });
    }
    expect(exerciseCautions(ex('Standing Military Press'), [flag('rotator_cuff')])[0]!.reasons).toEqual(['shoulder_overhead', 'rotator_cuff']);
  });

  it('ignores resolved flags, General flags and unrelated regions', () => {
    const squat = ex('Barbell Squat');
    expect(exerciseCautions(squat, [flag('knee', { status: 'resolved' }), flag(null), flag('wrist')])).toEqual([]);
  });
});
