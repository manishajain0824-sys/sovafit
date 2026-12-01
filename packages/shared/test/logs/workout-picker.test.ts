import { describe, expect, it } from 'vitest';
import { addLogExercise, completeSet, finishLog, pickChoice, swapLogExercise } from '../../src/logs/ops';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import {
  coachChoiceRange,
  coachChoiceWhen,
  didItLabel,
  isChanged,
  logFromCoachPlan,
  planChanges,
  planChangesLine,
  planChangesParts,
  planExerciseCount,
  workoutPickerGroups,
  type PastLogInput,
} from '../../src/logs/workout-picker';
import { swapLogFromPast } from '../../src/logs/workout-swap';
import type { WorkoutDoc } from '../../src/workouts/schema';
import { fixtureSectionedWorkout, fixtureWorkout, uuid } from './fixture';

const AT = '2026-11-30T10:00:00.000Z';
const TODAY = '2026-12-01'; // a Tuesday

function named(doc: WorkoutDoc, name: string, exerciseNames: string[] = []): WorkoutDoc {
  let i = 0;
  return {
    ...doc,
    id: uuid(),
    name,
    blocks: doc.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, exerciseName: exerciseNames[i++] ?? e.exerciseName })) })),
  };
}

/** Ticks every set of every exercise (only the picked option of a pick-one group can be ticked) and finishes. */
function doAll(log: WorkoutLogDoc): WorkoutLogDoc {
  let l = log;
  for (const b of l.blocks) for (const e of b.exercises) for (const s of e.sets) l = completeSet(l, s.id, AT);
  return finishLog(l, AT);
}

const plan = () => named(fixtureWorkout(), 'Full Body A', ['Dumbbell Bench Press', 'Pull-up', 'Squat']);
const exAt = (log: WorkoutLogDoc, bi: number, ei: number) => log.blocks[bi]!.exercises[ei]!;

describe('planChanges', () => {
  it('finds nothing when the plan was done as written', () => {
    const p = plan();
    const c = planChanges(p, doAll(startLogFromWorkout(p, uuid, AT)));
    expect(c).toEqual({ swaps: [], added: 0, removed: 0 });
    expect(isChanged(c)).toBe(false);
  });

  it('ignores weights, reps and set counts', () => {
    const p = plan();
    let log = startLogFromWorkout(p, uuid, AT);
    // Only the first set of each exercise ticked: fewer sets is not a change of exercise.
    for (const b of log.blocks) for (const e of b.exercises) log = completeSet(log, e.sets[1]!.id, AT);
    expect(isChanged(planChanges(p, finishLog(log, AT)))).toBe(false);
  });

  it('names a swap, counts an added exercise, and reads as one line', () => {
    const p = plan();
    let log = startLogFromWorkout(p, uuid, AT);
    log = swapLogExercise(log, exAt(log, 0, 0).id, { id: uuid(), name: 'Push-up', trackingType: 'reps' }, AT);
    log = addLogExercise(log, { id: uuid(), name: 'Plank', trackingType: 'time' }, uuid, AT);
    const c = planChanges(p, doAll(log));
    expect(c).toEqual({ swaps: [{ done: 'Push-up', planned: 'Dumbbell Bench Press' }], added: 1, removed: 0 });
    expect(planChangesLine(c)).toBe('Push-up instead of Dumbbell Bench Press · +1 exercise');
    expect(planChangesParts(c)[0]).toEqual({ strong: 'Push-up', text: ' instead of Dumbbell Bench Press' });
  });

  it('counts a planned exercise not done as removed', () => {
    const p = plan();
    let log = startLogFromWorkout(p, uuid, AT);
    for (const s of exAt(log, 0, 0).sets) log = completeSet(log, s.id, AT);
    for (const s of exAt(log, 1, 0).sets) log = completeSet(log, s.id, AT);
    const c = planChanges(p, finishLog(log, AT));
    expect(c).toEqual({ swaps: [], added: 0, removed: 1 });
    expect(planChangesLine(c)).toBe('−1 exercise');
  });

  it('counts a pick-one group once, whichever option was picked', () => {
    const p = fixtureSectionedWorkout();
    expect(planExerciseCount(p)).toBe(6);
    let log = startLogFromWorkout(p, uuid, AT);
    const choice = log.blocks.find((b) => b.kind === 'choice')!;
    log = pickChoice(log, choice.id, choice.exercises[1]!.id, AT);
    expect(isChanged(planChanges(p, doAll(log)))).toBe(false);
  });

  it('matches a repeat of a past workout (no plan links) by exercise', () => {
    const p = plan();
    const past = doAll(startLogFromWorkout(p, uuid, AT));
    const again = doAll(swapLogFromPast(past, null, uuid, AT));
    expect(isChanged(planChanges(p, again))).toBe(false);
  });

  it('summarises many swaps and removals', () => {
    const c = {
      swaps: [
        { done: 'A', planned: 'B' },
        { done: 'C', planned: 'D' },
        { done: 'E', planned: 'F' },
      ],
      added: 0,
      removed: 2,
    };
    expect(planChangesLine(c)).toBe('A instead of B · C instead of D · 1 more swapped · −2 exercises');
  });
});

describe('dates and labels', () => {
  it('covers this week and the two before it, Monday to Sunday', () => {
    expect(coachChoiceRange(TODAY)).toEqual({ from: '2026-11-16', to: '2026-12-06' });
  });

  it('says which week a plan is from', () => {
    expect(coachChoiceWhen('2026-12-03', TODAY)).toBe('This week’s plan');
    expect(coachChoiceWhen('2026-11-29', TODAY)).toBe('Last week’s plan');
    expect(coachChoiceWhen('2026-11-16', TODAY)).toBe('2 weeks ago');
  });

  it('dates a past workout', () => {
    expect(didItLabel('2026-11-30T15:00:00Z', '2026-12-01T15:00:00Z', 'UTC')).toBe('You did it yesterday');
    expect(didItLabel('2026-11-27T15:00:00Z', '2026-12-01T15:00:00Z', 'UTC')).toBe('You did it Fri 27 Nov');
    expect(didItLabel('2026-12-01T09:00:00Z', '2026-12-01T15:00:00Z', 'UTC')).toBe('You did it today');
  });
});

describe('workoutPickerGroups', () => {
  const fullA = plan();
  const lowerB = named(fixtureWorkout(), 'Lower B');
  const oldA = { ...plan(), id: uuid() };
  const planned = [
    { doc: oldA, scheduledOn: '2026-11-23' },
    { doc: fullA, scheduledOn: '2026-11-30' },
    { doc: lowerB, scheduledOn: '2026-11-28' },
    { doc: named(fixtureWorkout(), 'Too old'), scheduledOn: '2026-11-15' },
  ];
  const plans = new Map([...planned.map((w) => [w.doc.id, w.doc] as const)]);
  const past = (log: WorkoutLogDoc, finishedAt: string): PastLogInput => ({ logId: log.id, finishedAt, log });

  it('lists the coach’s workouts in the window, one per name, this week first', () => {
    const { coach } = workoutPickerGroups({ planned, past: [], plans, today: TODAY });
    expect(coach.map((c) => [c.plan.name, c.when, c.exerciseCount])).toEqual([
      ['Full Body A', 'This week’s plan', 3],
      ['Lower B', 'Last week’s plan', 3],
    ]);
    expect(coach[0]!.plan.id).toBe(fullA.id);
  });

  it('leaves out today’s workout being swapped', () => {
    const { coach } = workoutPickerGroups({ planned, past: [], plans, today: TODAY, excludeId: fullA.id });
    expect(coach.map((c) => c.plan.name)).toEqual(['Full Body A', 'Lower B']);
    expect(coach[0]!.plan.id).toBe(oldA.id);
  });

  it('shows a workout done exactly as planned only under the coach', () => {
    const done = doAll(startLogFromWorkout(fullA, uuid, AT));
    const { repeat } = workoutPickerGroups({ planned, past: [past(done, AT)], plans, today: TODAY });
    expect(repeat).toEqual([]);
  });

  it('tags a changed one, with the plan it followed', () => {
    let log = startLogFromWorkout(fullA, uuid, AT);
    log = swapLogExercise(log, exAt(log, 0, 0).id, { id: uuid(), name: 'Push-up', trackingType: 'reps' }, AT);
    const { repeat } = workoutPickerGroups({ planned, past: [past(doAll(log), AT)], plans, today: TODAY });
    expect(repeat).toHaveLength(1);
    expect(repeat[0]!.plan?.id).toBe(fullA.id);
    expect(repeat[0]!.changes?.swaps).toEqual([{ done: 'Push-up', planned: 'Dumbbell Bench Press' }]);
  });

  it('keeps the newest of a name, and compares a coach copy by its plan links', () => {
    const copy = doAll(logFromCoachPlan(lowerB, null, uuid, AT));
    expect(copy.workoutId).toBeNull();
    let older = startLogFromWorkout(lowerB, uuid, AT);
    older = addLogExercise(older, { id: uuid(), name: 'Plank', trackingType: 'time' }, uuid, AT);
    const { repeat } = workoutPickerGroups({
      planned,
      past: [past(doAll(older), '2026-11-28T10:00:00Z'), past(copy, '2026-11-30T10:00:00Z')],
      plans,
      today: TODAY,
    });
    expect(repeat).toEqual([]);
  });

  it('keeps a workout the client built, untagged, and one whose plan is outside the window', () => {
    const own = { ...doAll(logFromCoachPlan(named(fixtureWorkout(), 'Hotel gym'), null, uuid, AT)) };
    const unlinked = { ...own, blocks: own.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, plannedWorkoutExerciseId: null })) })) };
    const tooOld = planned[3]!.doc;
    const oldLog = doAll(startLogFromWorkout(tooOld, uuid, AT));
    const { repeat } = workoutPickerGroups({
      planned,
      past: [past(unlinked, '2026-11-29T10:00:00Z'), past(oldLog, '2026-11-15T10:00:00Z')],
      plans,
      today: TODAY,
    });
    expect(repeat.map((r) => [r.name, r.changes, r.plan?.id ?? null])).toEqual([
      ['Hotel gym', null, null],
      ['Too old', null, tooOld.id],
    ]);
  });
});

describe('logFromCoachPlan', () => {
  it('copies the plan as written, unplanned, keeping exercise links', () => {
    const p = plan();
    const log = logFromCoachPlan(p, null, uuid, AT);
    expect(log.workoutId).toBeNull();
    expect(log.swap).toBeUndefined();
    expect(log.name).toBe('Full Body A');
    expect(log.blocks.flatMap((b) => b.exercises.map((e) => e.plannedWorkoutExerciseId))).toEqual(p.blocks.flatMap((b) => b.exercises.map((e) => e.id)));
  });

  it('swaps today’s planned workout as a past workout', () => {
    const today = '11111111-1111-4111-8111-111111111111';
    expect(logFromCoachPlan(plan(), today, uuid, AT).swap).toEqual({ replacesWorkoutId: today, kind: 'past' });
  });
});
