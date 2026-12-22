import type { WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { sampleLog } from './log-fixtures';
import { finishPrompt, firstUntickedStop, startFinish, supersetSkip } from './logger-v2-finish';

describe('Finish workout with sets not ticked', () => {
  it('asks with the count, "Finish workout" and "Keep going"', () => {
    expect(finishPrompt(3)).toEqual({ title: 'Finish with 3 sets not ticked?', body: 'Unticked sets won’t be saved as done.', confirm: 'Finish workout', cancel: 'Keep going', goTo: 'Go to sets not done' });
    expect(finishPrompt(1)?.title).toBe('Finish with 1 set not ticked?');
  });
  it('everything ticked: no box', () => {
    expect(finishPrompt(0)).toBeNull();
  });
});

describe('Skip superset (head coach, 3 Dec 2026): also on the last superset, where it finishes the workout', () => {
  const page = { blockIndex: 2, exerciseIndex: 0, round: 1 };
  it('a page after it: on to that page’s first step, labelled with its exercise', () => {
    expect(supersetSkip({ superset: true, readOnly: false, nextPage: page, nextPageName: 'Leg Curl' })).toEqual({ to: 'step', stop: page, label: 'Skip superset, go to Leg Curl' });
  });
  it('the last superset: Skip superset finishes the workout (the same finish flow as Finish workout)', () => {
    expect(supersetSkip({ superset: true, readOnly: false, nextPage: null, nextPageName: null })).toEqual({ to: 'finish', label: 'Skip superset, finish workout' });
  });
  it('read only: no finish from Skip (the last superset keeps the count); earlier ones still move on', () => {
    expect(supersetSkip({ superset: true, readOnly: true, nextPage: null, nextPageName: null })).toBeNull();
    expect(supersetSkip({ superset: true, readOnly: true, nextPage: page, nextPageName: 'Leg Curl' })?.to).toBe('step');
  });
  it('a single exercise: no Skip superset', () => {
    expect(supersetSkip({ superset: false, readOnly: false, nextPage: page, nextPageName: 'Leg Curl' })).toBeNull();
    expect(supersetSkip({ superset: false, readOnly: false, nextPage: null, nextPageName: null })).toBeNull();
  });
});

describe('the finish flow (Finish workout, or Skip superset on the last superset) cancels a pending "Moving to … Stay" first', () => {
  it('sets not ticked: cancels the move, then asks', () => {
    const calls: string[] = [];
    startFinish(2, { cancelMove: () => calls.push('cancel'), finish: () => calls.push('finish'), ask: (p) => calls.push(`ask:${p.title}`) });
    expect(calls).toEqual(['cancel', 'ask:Finish with 2 sets not ticked?']);
  });
  it('everything ticked: cancels the move, then finishes', () => {
    const calls: string[] = [];
    startFinish(0, { cancelMove: () => calls.push('cancel'), finish: () => calls.push('finish'), ask: () => calls.push('ask') });
    expect(calls).toEqual(['cancel', 'finish']);
  });
});

describe('Go to sets not done (feature #75): the first step, in workout order, with a set not ticked', () => {
  const ids = ['b0', 'b1', 'b2', 'b3'];
  let n = 0;
  const set = (done: boolean, setType: 'normal' | 'warmup' | 'drop' = 'normal') => ({
    id: `s${++n}`,
    setType,
    target: { repsMin: 8, repsMax: 10, weightKg: 60, durationS: null, distanceM: null, toFailure: false, restSeconds: 90 },
    actualReps: null,
    actualWeightKg: null,
    actualDurationS: null,
    actualDistanceM: null,
    completedAt: done ? '2026-11-05T09:10:00.000Z' : null,
  });
  const ex = (name: string, sets: ReturnType<typeof set>[], trackingType = 'weight_reps') => ({
    id: `e${++n}`,
    exerciseId: `x${n}`,
    exerciseName: name,
    trackingType,
    plannedWorkoutExerciseId: null,
    swappedFromExerciseId: null,
    note: null,
    substituteId: null,
    substituteOptions: [],
    sets,
  });
  const block = (i: number, kind: string, exercises: ReturnType<typeof ex>[], pickedExerciseId: string | null = null) => ({ id: ids[i], sectionId: null, pickedExerciseId, kind, exercises });
  const logOf = (blocks: unknown[]) => ({ ...sampleLog(), blocks }) as unknown as WorkoutLogDoc;
  const order = (log: WorkoutLogDoc) => log.blocks.map((_, i) => i);

  it('skips fully ticked exercises and lands on the first one with an unticked set', () => {
    const log = logOf([block(0, 'straight', [ex('A', [set(true), set(true)])]), block(1, 'straight', [ex('B', [set(true), set(false)])]), block(2, 'straight', [ex('C', [set(false)])])]);
    expect(firstUntickedStop(log, order(log))).toEqual({ blockIndex: 1, exerciseIndex: 0, round: 1 });
  });
  it('a skipped earlier exercise (nothing ticked) is found before a later one', () => {
    const log = logOf([block(0, 'straight', [ex('A', [set(false)])]), block(1, 'straight', [ex('B', [set(false)])])]);
    expect(firstUntickedStop(log, order(log))?.blockIndex).toBe(0);
  });
  it('none left: null', () => {
    const log = logOf([block(0, 'straight', [ex('A', [set(true)])]), block(1, 'straight', [ex('B', [set(true), set(true, 'drop')])])]);
    expect(firstUntickedStop(log, order(log))).toBeNull();
  });
  it('a drop set or warm-up not ticked counts', () => {
    const drop = logOf([block(0, 'straight', [ex('A', [set(true), set(false, 'drop')])])]);
    expect(firstUntickedStop(drop, order(drop))?.blockIndex).toBe(0);
    const warm = logOf([block(0, 'straight', [ex('A', [set(true)])]), block(1, 'straight', [ex('B', [set(false, 'warmup'), set(true)])])]);
    expect(firstUntickedStop(warm, order(warm))?.blockIndex).toBe(1);
  });
  it('a cardio row not ticked counts', () => {
    const log = logOf([block(0, 'straight', [ex('Run', [set(false)], 'duration')])]);
    expect(firstUntickedStop(log, order(log))?.blockIndex).toBe(0);
  });
  it('a superset: the step (exercise and round) holding the unticked set, in step order', () => {
    // Round 1 all ticked; round 2 has B unticked only.
    const log = logOf([block(0, 'superset', [ex('A', [set(true), set(true)]), ex('B', [set(true), set(false)])])]);
    expect(firstUntickedStop(log, order(log))).toEqual({ blockIndex: 0, exerciseIndex: 1, round: 2 });
  });
  it('a merged superset screen (3 and 4 sets): set 3 ticked, set 4 open is found on that screen, not a later exercise', () => {
    const log = logOf([
      block(0, 'superset', [ex('A', [set(true), set(true), set(true)]), ex('B', [set(true), set(true), set(true), set(false)])]),
      block(1, 'straight', [ex('C', [set(false)])]),
    ]);
    expect(firstUntickedStop(log, order(log))).toEqual({ blockIndex: 0, exerciseIndex: 1, round: 3 });
  });
  it('a skipped superset (unticked) before a later unticked exercise is found first', () => {
    const log = logOf([block(0, 'superset', [ex('A', [set(false)]), ex('B', [set(false)])]), block(1, 'straight', [ex('C', [set(false)])])]);
    expect(firstUntickedStop(log, order(log))).toEqual({ blockIndex: 0, exerciseIndex: 0, round: 1 });
  });
  it('a pick-one group not yet picked counts; once picked only the picked option does', () => {
    const a = ex('Slam', [set(false)]);
    const b = ex('Walk', [set(true)]);
    const unpicked = logOf([block(0, 'straight', [ex('A', [set(true)])]), block(1, 'choice', [a, b])]);
    expect(firstUntickedStop(unpicked, order(unpicked))?.blockIndex).toBe(1);
    const pickedDone = logOf([block(0, 'choice', [a, b], b.id)]);
    expect(firstUntickedStop(pickedDone, order(pickedDone))).toBeNull();
  });
  it('follows the logger page order given, not the block array order', () => {
    const log = logOf([block(0, 'straight', [ex('A', [set(false)])]), block(1, 'straight', [ex('B', [set(false)])])]);
    expect(firstUntickedStop(log, [1, 0])?.blockIndex).toBe(1);
  });
});
