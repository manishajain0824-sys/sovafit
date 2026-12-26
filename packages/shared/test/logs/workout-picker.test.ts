import { describe, expect, it } from 'vitest';
import { addLogExercise, completeSet, finishLog, pickChoice, swapLogExercise } from '../../src/logs/ops';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { emptyLog, startLogFromWorkout } from '../../src/logs/start';
import {
  coachChoiceRange,
  coachChoiceWhen,
  didItLabel,
  isChanged,
  linkedPlanExerciseIds,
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
    expect(c).toEqual({ swaps: [], added: 0, removed: 0, addedNames: [], removedNames: [] });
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
    expect(c).toEqual({ swaps: [{ done: 'Push-up', planned: 'Dumbbell Bench Press' }], added: 1, removed: 0, addedNames: ['Plank'], removedNames: [] });
    expect(planChangesLine(c)).toBe('Push-up instead of Dumbbell Bench Press · +1 exercise');
    expect(planChangesParts(c)[0]).toEqual({ strong: 'Push-up', text: ' instead of Dumbbell Bench Press' });
  });

  it('counts a planned exercise not done as removed', () => {
    const p = plan();
    let log = startLogFromWorkout(p, uuid, AT);
    for (const s of exAt(log, 0, 0).sets) log = completeSet(log, s.id, AT);
    for (const s of exAt(log, 1, 0).sets) log = completeSet(log, s.id, AT);
    const c = planChanges(p, finishLog(log, AT));
    expect(c).toEqual({ swaps: [], added: 0, removed: 1, addedNames: [], removedNames: ['Squat'] });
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
      addedNames: [],
      removedNames: ['G', 'H'],
    };
    expect(planChangesLine(c)).toBe('A instead of B · C instead of D · 1 more swapped · −2 exercises');
  });
});

describe('dates and labels', () => {
  it('covers this week up to today and the two weeks before it, never a later day', () => {
    expect(coachChoiceRange(TODAY)).toEqual({ from: '2026-11-16', to: TODAY });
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

  it('never offers a later day this week (Live Sync may rebuild it and break a copy’s links)', () => {
    const thursday = { doc: named(fixtureWorkout(), 'Upper Thursday'), scheduledOn: '2026-12-03' };
    const today = { doc: named(fixtureWorkout(), 'Today’s'), scheduledOn: TODAY };
    const { coach } = workoutPickerGroups({ planned: [...planned, thursday, today], past: [], plans, today: TODAY });
    expect(coach.map((c) => c.plan.name)).toContain('Today’s');
    expect(coach.map((c) => c.plan.name)).not.toContain('Upper Thursday');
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

  it('never compares a session of a workout shared without a day with that workout as the coach has it now', () => {
    const shared = plan();
    const done = doAll(startLogFromWorkout(shared, uuid, AT));
    // The coach has since put another exercise in place of the first one, in the same workout.
    const edited: WorkoutDoc = {
      ...shared,
      blocks: shared.blocks.map((b, bi) => (bi === 0 ? { ...b, exercises: b.exercises.map((e, i) => (i === 0 ? { ...e, id: uuid(), exerciseId: uuid(), exerciseName: 'Lunge' } : e)) } : b)),
    };
    const groups = (log: WorkoutLogDoc) => workoutPickerGroups({ planned: [], past: [past(log, AT)], plans: new Map([[edited.id, edited]]), today: TODAY });
    expect(groups({ ...done, workoutId: null, anyTimeWorkoutId: shared.id }).repeat).toMatchObject([{ logId: done.id, plan: null, changes: null }]);
    // Done as that day's planned workout: still compared.
    expect(groups({ ...done, anyTimeWorkoutId: uuid() }).repeat[0]!.changes).not.toBeNull();
  });

  it('tags a changed one, with the plan it followed', () => {
    let log = startLogFromWorkout(fullA, uuid, AT);
    log = swapLogExercise(log, exAt(log, 0, 0).id, { id: uuid(), name: 'Push-up', trackingType: 'reps' }, AT);
    const { repeat } = workoutPickerGroups({ planned, past: [past(doAll(log), AT)], plans, today: TODAY });
    expect(repeat).toHaveLength(1);
    expect(repeat[0]!.plan?.id).toBe(fullA.id);
    expect(repeat[0]!.changes?.swaps).toEqual([{ done: 'Push-up', planned: 'Dumbbell Bench Press' }]);
  });

  it('keeps the newest of a name; a coach copy done as written is offered only under the coach', () => {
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

  it('compares a copy of last week’s same-name workout with last week’s, not this week’s', () => {
    // oldA (23 Nov) and fullA (30 Nov) are both "Full Body A" with different exercises.
    const copy = doAll(logFromCoachPlan(oldA, null, uuid, AT));
    const { repeat } = workoutPickerGroups({ planned, past: [past(copy, AT)], plans, today: TODAY });
    // Done exactly as last week's plan: no Changed tag (by name it would have been compared with fullA and tagged).
    expect(repeat.map((r) => [r.name, r.plan?.id, r.changes])).toEqual([['Full Body A', oldA.id, null]]);
  });

  it('keeps the tag through a coach rename', () => {
    let log = logFromCoachPlan(lowerB, null, uuid, AT);
    log = swapLogExercise(log, exAt(log, 0, 0).id, { id: uuid(), name: 'Push-up', trackingType: 'reps' }, AT);
    const renamed = { ...lowerB, name: 'Legs Day' };
    const renamedPlans = new Map(plans).set(lowerB.id, renamed);
    const renamedPlanned = planned.map((w) => (w.doc.id === lowerB.id ? { ...w, doc: renamed } : w));
    const { repeat } = workoutPickerGroups({ planned: renamedPlanned, past: [past(doAll(log), AT)], plans: renamedPlans, today: TODAY });
    expect(repeat).toHaveLength(1);
    expect(repeat[0]!.name).toBe('Lower B');
    expect(repeat[0]!.plan?.id).toBe(lowerB.id);
    expect(repeat[0]!.changes?.swaps).toHaveLength(1);
  });

  it('never compares a workout the client built with a coach workout of the same name', () => {
    let own = emptyLog('Full Body A', uuid, AT);
    own = addLogExercise(own, { id: uuid(), name: 'Rowing', trackingType: 'time' }, uuid, AT);
    const { repeat } = workoutPickerGroups({ planned, past: [past(doAll(own), AT)], plans, today: TODAY });
    expect(repeat.map((r) => [r.name, r.plan, r.changes])).toEqual([['Full Body A', null, null]]);
  });

  it('tags a copy whose plan is older than 3 weeks (found by its links), and keeps it under Repeat when unchanged', () => {
    const tooOld = planned[3]!.doc;
    let changed = logFromCoachPlan(tooOld, null, uuid, AT);
    changed = addLogExercise(changed, { id: uuid(), name: 'Plank', trackingType: 'time' }, uuid, AT);
    const { repeat } = workoutPickerGroups({ planned, past: [past(doAll(changed), AT)], plans, today: TODAY });
    expect(repeat.map((r) => [r.plan?.id, r.changes?.added])).toEqual([[tooOld.id, 1]]);
    const same = workoutPickerGroups({ planned, past: [past(doAll(logFromCoachPlan(tooOld, null, uuid, AT)), AT)], plans, today: TODAY });
    expect(same.repeat.map((r) => [r.name, r.changes])).toEqual([['Too old', null]]);
  });

  it('has no tag when the log’s links don’t resolve to a plan that was read', () => {
    const copy = doAll(logFromCoachPlan(lowerB, null, uuid, AT));
    const { repeat } = workoutPickerGroups({ planned: [], past: [past(copy, AT)], plans: new Map<string, WorkoutDoc>(), today: TODAY });
    expect(repeat.map((r) => [r.plan, r.changes])).toEqual([[null, null]]);
  });
});

describe('logFromCoachPlan', () => {
  it('copies the plan as written, unplanned, keeping its exercise links', () => {
    const p = plan();
    const log = logFromCoachPlan(p, null, uuid, AT);
    expect(log.workoutId).toBeNull();
    expect(log.swap).toBeUndefined();
    expect(log.name).toBe('Full Body A');
    expect(log.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId))).toEqual(p.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)));
    expect(log.blocks.flatMap((b) => b.exercises.map((e) => e.plannedWorkoutExerciseId))).toEqual(p.blocks.flatMap((b) => b.exercises.map((e) => e.id)));
    expect(linkedPlanExerciseIds(log)).toEqual(p.blocks.flatMap((b) => b.exercises.map((e) => e.id)));
  });

  it('swaps today’s planned workout as a past workout', () => {
    const today = '11111111-1111-4111-8111-111111111111';
    expect(logFromCoachPlan(plan(), today, uuid, AT).swap).toEqual({ replacesWorkoutId: today, kind: 'past' });
  });
});
