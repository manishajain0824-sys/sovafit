import { describe, expect, it } from 'vitest';
import { BUILTIN_CORRECTIVES } from '../../src/assessment/correctives';
import { CONTRAINDICATIONS, exerciseCautions } from '../../src/safety/contraindications';
import { addPick, checkPicks, defaultPicks, exerciseOptions, reopenedPicks, swapPick, type CorrectiveChoice, type CorrectivePick } from '../../src/assessment/suggested';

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

  describe('a draft opened again after a new flag', () => {
    const pick = (exerciseId: string, byCoach?: boolean): CorrectivePick => ({ muscleId: 'glute_medius', status: 'under', exerciseId, ...(byCoach === undefined ? {} : { byCoach }) });
    const ids = (picks: CorrectivePick[]) => picks.map((p) => p.exerciseId);

    it('drops what the app picked and now conflicts; an old draft that does not say who picked counts as the app', () => {
      for (const saved of [[pick('step_down'), pick('side_lying')], [pick('step_down', false), pick('side_lying', false)]]) {
        expect(ids(reopenedPicks(options([]), saved))).toEqual(['step_down', 'side_lying']);
        expect(ids(reopenedPicks(options([knee]), saved))).toEqual(['side_lying']);
      }
    });

    it('keeps what the coach added or swapped in, with its caution', () => {
      const added = addPick([], pick('step_down'));
      const swapped = swapPick([pick('side_lying')], pick('side_lying'), 'step_down');
      for (const saved of [added, swapped]) expect(ids(reopenedPicks(options([knee]), saved))).toEqual(['step_down']);
      expect(options([knee])[0]!.options.find((o) => o.exerciseId === 'step_down')!.caution).toEqual(knee);
    });

    it('drops an app-picked built-in the rules cannot check, flag or not, and one held for the flag', () => {
      const over = (key: string, name: string): CorrectiveChoice => ({ ...builtin(key, name), direction: 'over', muscles: [{ muscleId: 'chest', side: 'L' }] });
      const chest = [{ muscleId: 'chest' as const, status: 'over' as const, sides: ['L' as const], sources: [] }];
      const at = (c: CorrectiveChoice, flags: Parameters<typeof exerciseOptions>[4]) =>
        ids(reopenedPicks(exerciseOptions(chest, [], [c], {}, flags), [{ muscleId: 'chest', status: 'over', exerciseId: c.exerciseId }]));
      expect(at(over('mystery', 'Mystery Drill'), [])).toEqual([]);
      const roller = over('thoracic_extension_foam_roller', 'Thoracic Extension on Foam Roller');
      expect(at(roller, [])).toEqual(['thoracic_extension_foam_roller']);
      expect(at(roller, [{ ...knee, region: 'rotator_cuff' }])).toEqual([]);
    });

    it("keeps the coach's own exercise the rules do not know, and an emptied workout stays empty", () => {
      const own = exerciseOptions(groups, [{ ...builtin('mine', 'My Drill'), builtinKey: null, correctiveId: 'c1' }], choices, {}, [knee]);
      expect(ids(reopenedPicks(own, [pick('mine')]))).toEqual(['mine']);
      expect(reopenedPicks(options([]), [])).toEqual([]);
    });

    it('a save keeps who picked it, and takes only true or false', () => {
      const id = '00000000-0000-4000-8000-000000000001';
      expect(checkPicks([pick(id, true)])).toEqual([pick(id, true)]);
      expect(checkPicks([pick(id, false)])).toEqual([pick(id)]);
      expect(checkPicks([{ ...pick(id), byCoach: 'yes' }])).toBeNull();
    });
  });

  it('offers Side Neck Stretch for Upper traps but never pre-picks it, flags or not', () => {
    const neck: CorrectiveChoice = { ...builtin('upper_trap_stretch', 'Side Neck Stretch'), direction: 'over', muscles: [{ muscleId: 'upper_traps', side: 'L' }] };
    const traps = [{ muscleId: 'upper_traps' as const, status: 'over' as const, sides: ['L' as const], sources: [] }];
    for (const flags of [[], [knee]]) {
      const out = exerciseOptions(traps, [], [neck], {}, flags);
      expect(out[0]!.options.map((o) => o.exerciseId)).toEqual(['upper_trap_stretch']);
      expect(defaultPicks(out)).toEqual([]);
    }
  });

  it('never pre-picks any built-in the rules cannot check, with or without a flag, and still offers it', () => {
    let unknown = 0;
    for (const b of BUILTIN_CORRECTIVES) {
      const one: CorrectiveChoice = { ...builtin(b.key, b.libraryName), direction: b.direction, muscles: [{ muscleId: b.muscles[0]!, side: 'L' }] };
      const known = exerciseCautions({ name: b.libraryName, primaryMuscles: [] }, []).checked;
      if (!known) unknown += 1;
      const at = [{ muscleId: b.muscles[0]!, status: b.direction, sides: ['L' as const], sources: [] }];
      const out = exerciseOptions(at, [], [one], {}, []);
      expect(out[0]!.options.map((o) => o.exerciseId), b.libraryName).toEqual([b.key]);
      expect(defaultPicks(out), b.libraryName).toHaveLength(known ? 1 : 0);
      if (!known) expect(defaultPicks(exerciseOptions(at, [], [one], {}, [knee])), b.libraryName).toEqual([]);
    }
    expect(unknown).toBeGreaterThan(0);
  });

  it('holds Thoracic Extension on Foam Roller back while a neck, lower back, shoulder or rotator cuff flag is open, and still offers it', () => {
    const roller: CorrectiveChoice = { ...builtin('thoracic_extension_foam_roller', 'Thoracic Extension on Foam Roller'), direction: 'over', muscles: [{ muscleId: 'chest', side: 'L' }] };
    const chest = [{ muscleId: 'chest' as const, status: 'over' as const, sides: ['L' as const], sources: [] }];
    const at = (flags: Parameters<typeof exerciseOptions>[4]) => exerciseOptions(chest, [], [roller], {}, flags);
    for (const region of ['neck', 'lower_back', 'shoulders', 'rotator_cuff'] as const) {
      for (const type of ['pain', 'injury', 'limitation'] as const) {
        const flag = { region, side: 'L', type, status: 'open', note: '' } as const;
        // Not only the first flag: the knee flag before it must not hide it.
        for (const flags of [[flag], [knee, flag]]) {
          const out = at(flags);
          expect(defaultPicks(out), `${region} ${type}`).toEqual([]);
          expect(out[0]!.options.map((o) => [o.exerciseId, o.unchecked]), `${region} ${type}`).toEqual([['thoracic_extension_foam_roller', flag]]);
        }
        expect(defaultPicks(at([{ ...flag, status: 'resolved' }])), `${region} resolved`).toHaveLength(1);
      }
    }
    expect(defaultPicks(at([]))).toHaveLength(1);
  });

  it("pre-picks the coach's own even when the rules do not know it", () => {
    const out = exerciseOptions(groups, [{ ...builtin('mine', 'My Drill'), builtinKey: null, correctiveId: 'c1' }], choices, {}, []);
    expect(defaultPicks(out).map((p) => p.exerciseId)).toEqual(['mine']);
  });

  it('picks nothing when every built-in is cautioned', () => {
    expect(defaultPicks(exerciseOptions(groups, [], choices.slice(0, 1), {}, [knee]))).toEqual([]);
  });

  it('ignores a resolved flag', () => {
    const out = options([{ ...knee, status: 'resolved' }]);
    expect(out[0]!.options.map((o) => [o.exerciseId, o.caution, o.unchecked])).toEqual([['step_down', null, null], ['side_lying', null, null]]);
  });

  it('does not default-pick an unrecognised built-in under an open regional flag, and sorts it after checked ones', () => {
    const out = exerciseOptions(groups, [], [builtin('odd', 'Mystery Drill'), ...choices], {}, [knee]);
    expect(out[0]!.options.map((o) => o.exerciseId)).toEqual(['side_lying', 'odd', 'step_down']);
    expect(out[0]!.options[1]!.unchecked).toEqual(knee);
    expect(defaultPicks(exerciseOptions(groups, [], [builtin('odd', 'Mystery Drill')], {}, [knee]))).toEqual([]);
  });

  it('treats a match on an unsigned row as not checked', () => {
    const rows = CONTRAINDICATIONS as unknown as { signedOff: boolean }[];
    const before = rows.map((r) => r.signedOff);
    try {
      rows.forEach((r) => (r.signedOff = false));
      const step = options([knee])[0]!.options.find((o) => o.exerciseId === 'step_down')!;
      expect([step.caution, step.unchecked]).toEqual([null, knee]);
    } finally {
      rows.forEach((r, i) => (r.signedOff = before[i]!));
    }
  });

  it("does not default-pick the coach's own cautioned exercise", () => {
    const out = exerciseOptions(groups, [{ ...builtin('mine', 'Step-Down'), builtinKey: null }], choices.slice(1), {}, [knee]);
    expect(defaultPicks(out).map((p) => p.exerciseId)).toEqual(['side_lying']);
  });

  it('never pushes a cautioned option out of the list', () => {
    const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((k) => builtin(k, 'Side Lying Leg Raise'));
    const out = exerciseOptions(groups, [], [...many, builtin('step_down', 'Step-Down')], {}, [knee]);
    expect(out[0]!.options.at(-1)!.exerciseId).toBe('step_down');
  });
});
