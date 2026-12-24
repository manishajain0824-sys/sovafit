import { describe, expect, it } from 'vitest';
import type { MuscleId } from '../../src/anatomy/muscles';
import type { ConfirmedGroup } from '../../src/assessment/marks';
import {
  MAX_WORKOUT_EXERCISES,
  addChoices,
  addPick,
  buildSuggestedWorkout,
  cautionText,
  defaultPicks,
  exerciseOptions,
  removePick,
  suggestedWorkoutLine,
  swapChoices,
  swapPick,
  uncheckedText,
  workoutSections,
  type CorrectiveChoice,
  type CorrectivePick,
  type OptionGroup,
} from '../../src/assessment/suggested';

const choice = (exerciseId: string, name: string, direction: 'over' | 'under', muscles: MuscleId[], over: Partial<CorrectiveChoice> = {}): CorrectiveChoice => ({
  exerciseId,
  name,
  trackingType: 'reps',
  imageUrl: null,
  direction,
  muscles: muscles.map((muscleId) => ({ muscleId, side: 'L' })),
  dose: { sets: 2, reps: 12, seconds: null, eachSide: true },
  correctiveId: null,
  builtinKey: exerciseId,
  evidence: 'moderate',
  ...over,
});
const group = (muscleId: MuscleId, status: 'over' | 'under'): ConfirmedGroup => ({ muscleId, status, sides: ['L'], sources: [] });
const pick = (muscleId: MuscleId, status: 'over' | 'under', exerciseId: string): CorrectivePick => ({ muscleId, status, exerciseId });
const knee = { region: 'knee', side: 'L', type: 'pain', status: 'open', note: '' } as const;

const library = [
  choice('roll', 'Calf Roll', 'over', ['calves']),
  choice('stretch', 'Calf Stretch', 'over', ['calves']),
  choice('hipstretch', 'Hip Stretch', 'over', ['hip_flexors']),
  choice('clam', 'Clamshell', 'under', ['glute_medius']),
  choice('bridge', 'Bridge', 'under', ['glute_medius', 'glute_max']),
  choice('quadruped', 'Quadruped Extension', 'under', ['glute_max']),
];
// confirmedGroups lists the possibly underactive muscles first; the workout releases and stretches first.
const groups: OptionGroup[] = exerciseOptions([group('glute_medius', 'under'), group('glute_max', 'under'), group('calves', 'over'), group('hip_flexors', 'over')], [], library);
// What a coach may start from here. (The app itself never pre-picks an exercise the safety rules do not know: suggested-flags.test.ts.)
const START = [pick('glute_medius', 'under', 'clam'), pick('glute_max', 'under', 'bridge'), pick('calves', 'over', 'roll'), pick('hip_flexors', 'over', 'hipstretch')];
const ids = (picks: CorrectivePick[], g = groups) => workoutSections(g, picks).map((s) => [s.status, s.rows.map((r) => `${r.muscleId}:${r.option.exerciseId}`)]);

describe('workoutSections', () => {
  it('lists the picks: release and stretch first, then strengthen, under the muscle each is for', () => {
    expect(ids(START)).toEqual([
      ['over', ['calves:roll', 'hip_flexors:hipstretch']],
      ['under', ['glute_medius:clam', 'glute_max:bridge']],
    ]);
  });

  it('shows an exercise picked for two muscles once, exactly like the workout it makes', () => {
    const picks = [pick('glute_medius', 'under', 'bridge'), pick('glute_max', 'under', 'bridge'), pick('glute_max', 'under', 'quadruped'), pick('calves', 'over', 'stretch')];
    expect(ids(picks)).toEqual([
      ['over', ['calves:stretch']],
      ['under', ['glute_medius:bridge', 'glute_max:quadruped']],
    ]);
    let n = 0;
    const doc = buildSuggestedWorkout({ name: 'x', groups, picks, makeId: () => String(++n) });
    expect(doc!.blocks.map((b) => b.exercises[0]!.exerciseId)).toEqual(['stretch', 'bridge', 'quadruped']);
  });

  it('keeps a group whose exercises were all removed, and leaves out a group with no confirmed muscle', () => {
    expect(ids([pick('calves', 'over', 'roll')])).toEqual([['over', ['calves:roll']], ['under', []]]);
    expect(ids([], groups.filter((g) => g.status === 'over'))).toEqual([['over', []]]);
    expect(workoutSections([], [])).toEqual([]);
  });

  it('ignores picks that no longer fit (an exercise or muscle that is gone)', () => {
    expect(ids([pick('calves', 'over', 'gone'), pick('hamstrings', 'over', 'roll')])).toEqual([['over', []], ['under', []]]);
  });
});

describe('swap', () => {
  const picks = START;

  it("offers the same muscle's exercises: the current one and those not in the workout yet", () => {
    expect(swapChoices(groups, picks, pick('calves', 'over', 'roll')).map((o) => o.exerciseId)).toEqual(['roll', 'stretch']);
    // Bridge is in the workout for glute max already.
    expect(swapChoices(groups, picks, pick('glute_medius', 'under', 'clam')).map((o) => o.exerciseId)).toEqual(['clam']);
    expect(swapChoices(groups, picks, pick('hamstrings', 'over', 'roll'))).toEqual([]);
  });

  it('puts the new exercise in the place of the old one and changes nothing else', () => {
    const next = swapPick(picks, pick('calves', 'over', 'roll'), 'stretch');
    expect(next.map((p) => p.exerciseId)).toEqual(picks.map((p) => (p.exerciseId === 'roll' ? 'stretch' : p.exerciseId)));
    expect(ids(next)[0]).toEqual(['over', ['calves:stretch', 'hip_flexors:hipstretch']]);
  });

  it('takes the old exercise out under every muscle it was picked for, so it does not come back', () => {
    const both = [pick('glute_medius', 'under', 'bridge'), pick('glute_max', 'under', 'bridge')];
    expect(swapPick(both, both[0]!, 'clam')).toEqual([{ ...pick('glute_medius', 'under', 'clam'), byCoach: true }]);
  });

  it('keeps the picks as they are when the same exercise is chosen', () => {
    expect(swapPick(picks, picks[0]!, picks[0]!.exerciseId)).toEqual(picks);
  });
});

describe('add and remove', () => {
  const picks = START;

  it('offers what is not in the workout yet, under each muscle', () => {
    expect(addChoices(groups, picks, 'over').map((g) => [g.muscleId, g.options.map((o) => o.exerciseId)])).toEqual([['calves', ['stretch']]]);
    expect(addChoices(groups, picks, 'under').map((g) => [g.muscleId, g.options.map((o) => o.exerciseId)])).toEqual([['glute_max', ['quadruped']]]);
  });

  it('offers an exercise that fits two muscles once', () => {
    expect(addChoices(groups, [], 'under').map((g) => [g.muscleId, g.options.map((o) => o.exerciseId)])).toEqual([
      ['glute_medius', ['clam', 'bridge']],
      ['glute_max', ['quadruped']],
    ]);
  });

  it('offers nothing when everything is in the workout, or the workout is full', () => {
    expect(addChoices(groups, addPick(picks, pick('calves', 'over', 'stretch')), 'over')).toEqual([]);
    const many = Array.from({ length: MAX_WORKOUT_EXERCISES + 1 }, (_, i) => choice(`e${i}`, `E ${i}`, 'over', ['calves'], { correctiveId: `c${i}`, builtinKey: null }));
    const full = exerciseOptions([group('calves', 'over')], many, []);
    expect(addChoices(full, many.slice(0, MAX_WORKOUT_EXERCISES).map((c) => pick('calves', 'over', c.exerciseId)), 'over')).toEqual([]);
  });

  it('adds once, and removing takes the exercise out under every muscle', () => {
    const extra = pick('calves', 'over', 'stretch');
    expect(addPick(addPick(picks, extra), extra)).toEqual([...picks, { ...extra, byCoach: true }]);
    const both = [pick('glute_medius', 'under', 'bridge'), pick('glute_max', 'under', 'bridge'), pick('calves', 'over', 'roll')];
    expect(removePick(both, 'bridge')).toEqual([pick('calves', 'over', 'roll')]);
  });
});

describe('cautions', () => {
  it('never pre-picks a cautioned exercise, and carries the caution in the swap, add and workout lists', () => {
    const step = choice('step_down', 'Step-Down', 'under', ['glute_medius']);
    const side = choice('side_lying', 'Side Lying Leg Raise', 'under', ['glute_medius']);
    const g = exerciseOptions([group('glute_medius', 'under')], [], [step, side], {}, [knee]);
    const picks = defaultPicks(g);
    expect(picks.map((p) => p.exerciseId)).toEqual(['side_lying']);
    expect(swapChoices(g, picks, picks[0]!).map((o) => [o.exerciseId, o.caution])).toEqual([['side_lying', null], ['step_down', knee]]);
    expect(addChoices(g, picks, 'under')[0]!.options[0]!.caution).toEqual(knee);
    expect(workoutSections(g, swapPick(picks, picks[0]!, 'step_down'))[0]!.rows[0]!.option.caution).toEqual(knee);
  });

  it('says which open flag to check, with the first name', () => {
    expect(cautionText(knee, 'John')).toBe('Open Left knee pain: check this exercise with John');
    expect(uncheckedText(knee)).toBe('Not checked against the open Left knee pain');
  });
});

describe('suggestedWorkoutLine', () => {
  it('counts the exercises and the confirmed muscles', () => {
    expect(suggestedWorkoutLine(groups, 5, 'John')).toBe('5 exercises for John’s 4 confirmed muscles');
    expect(suggestedWorkoutLine(groups.slice(0, 1), 1, 'John')).toBe('1 exercise for John’s 1 confirmed muscle');
  });

  it('counts a muscle marked over on one side and under on the other once', () => {
    expect(suggestedWorkoutLine(exerciseOptions([group('calves', 'over'), group('calves', 'under')], [], []), 0, 'John')).toBe('No exercises picked for John’s 1 confirmed muscle');
  });
});
