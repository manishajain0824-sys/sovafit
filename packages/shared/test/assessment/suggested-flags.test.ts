import { describe, expect, it } from 'vitest';
import { defaultPicks, exerciseOptions, type CorrectiveChoice } from '../../src/assessment/suggested';

const builtin = (key: string, name: string): CorrectiveChoice => ({
  exerciseId: key,
  name,
  trackingType: 'weight_reps',
  imageUrl: null,
  direction: 'under',
  muscles: [{ muscleId: 'glute_medius', side: 'L' }],
  dose: { sets: 3, reps: 8, seconds: null, eachSide: true },
  correctiveId: null,
  builtinKey: key,
  evidence: 'moderate',
});
const choices = [builtin('step_down', 'Step-Down'), builtin('side_lying', 'Side Lying Leg Raise')];
const groups = [{ muscleId: 'glute_medius' as const, status: 'under' as const, sides: ['L' as const], sources: [] }];
const knee = { region: 'knee', side: 'L', type: 'pain', status: 'open', note: '' } as const;
const options = (flags: Parameters<typeof exerciseOptions>[4]) => exerciseOptions(groups, [], choices, {}, flags);

describe('correctives and flags', () => {
  it('keeps list order and picks the first with no flags', () => {
    expect(options([])[0]!.options.map((o) => [o.exerciseId, o.caution])).toEqual([['step_down', null], ['side_lying', null]]);
    expect(defaultPicks(options([]))[0]!.exerciseId).toBe('step_down');
  });

  it('demotes, marks and does not default-pick Step-Down with an open knee flag', () => {
    const out = options([knee]);
    expect(out[0]!.options.map((o) => o.exerciseId)).toEqual(['side_lying', 'step_down']);
    expect(out[0]!.options[1]!.caution).toEqual(knee);
    expect(defaultPicks(out)[0]!.exerciseId).toBe('side_lying');
  });

  it('picks nothing when every built-in is cautioned', () => {
    expect(defaultPicks(exerciseOptions(groups, [], choices.slice(0, 1), {}, [knee]))).toEqual([]);
  });
});
