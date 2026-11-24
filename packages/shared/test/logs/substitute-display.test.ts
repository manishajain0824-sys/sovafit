// What the coach sees of substitutes (approved mockups LG4, LG4b): the "1 sub" chip, each option's line, and the
// live view's "Doing the substitute (planned: …)".
import { describe, expect, it } from 'vitest';
import { completeSet } from '../../src/logs/ops';
import { startLogFromWorkout } from '../../src/logs/start';
import {
  chooseSubstitute,
  chosenSubstituteNote,
  otherSubstituteOptions,
  substituteCountLabel,
  substituteOptionLine,
  substituteStatus,
  substitutesIfTakenLine,
} from '../../src/logs/substitutes';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { addStraightBlock, addSubstitute, emptyWorkout, updateSubstitute, updateSubstituteSet } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

const LB = 0.45359237;
const T0 = '2026-11-21T10:00:00.000Z';
const SPLIT: ExercisePick = { id: uuid(), name: 'Split Squats', trackingType: 'weight_reps' };
const LUNGE: ExercisePick = { id: uuid(), name: 'Dumbbell Rear Lunge', trackingType: 'weight_reps' };
const STEP: ExercisePick = { id: uuid(), name: 'Step Up', trackingType: 'reps' };
const PLANK: ExercisePick = { id: uuid(), name: 'Plank', trackingType: 'time' };

/** Split Squats (or Dumbbell Rear Lunge, 3 × 10 @ 20 lb, "On wooden box (reverse box lunge)"), then a Plank. */
function workout(extra = false): WorkoutDoc {
  let d = emptyWorkout(uuid, 'Lower');
  d = addStraightBlock(d, SPLIT, uuid, 3);
  d = addStraightBlock(d, PLANK, uuid, 1);
  const b = d.blocks[0]!;
  const ex = b.exercises[0]!;
  d = addSubstitute(d, b.id, ex.id, LUNGE, uuid);
  if (extra) d = addSubstitute(d, b.id, ex.id, STEP, uuid);
  const sub = d.blocks[0]!.exercises[0]!.substitutes[0]!;
  d = updateSubstitute(d, b.id, ex.id, sub.id, { note: 'On wooden box (reverse box lunge)' });
  for (const s of d.blocks[0]!.exercises[0]!.substitutes[0]!.sets) {
    d = updateSubstituteSet(d, b.id, ex.id, sub.id, s.id, { targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 20 * LB });
  }
  return WorkoutDoc.parse(d);
}

const split = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const plank = (l: WorkoutLogDoc) => l.blocks[1]!.exercises[0]!;
const swapped = (l: WorkoutLogDoc) => chooseSubstitute(l, split(l).id, split(l).substituteOptions[1]!.substituteId, uuid, T0);

describe('substituteCountLabel (the exercise list chip)', () => {
  it('counts the coach-added substitutes, not the planned exercise', () => {
    expect(substituteCountLabel(split(startLogFromWorkout(workout(), uuid, T0)))).toBe('1 sub');
    expect(substituteCountLabel(split(startLogFromWorkout(workout(true), uuid, T0)))).toBe('2 subs');
    expect(substituteCountLabel(plank(startLogFromWorkout(workout(), uuid, T0)))).toBeNull();
  });
  it('still counts them after the client switched', () => {
    expect(substituteCountLabel(split(swapped(startLogFromWorkout(workout(), uuid, T0))))).toBe('1 sub');
  });
});

describe('substituteOptionLine', () => {
  it('reads the note, then the plan, in the coach’s units', () => {
    const [, lunge] = split(startLogFromWorkout(workout(), uuid, T0)).substituteOptions;
    expect(substituteOptionLine(lunge!, 'lb')).toBe('On wooden box (reverse box lunge) · 3 × 10 reps · 20 lb');
    expect(substituteOptionLine({ ...lunge!, note: null }, 'lb')).toBe('3 × 10 reps · 20 lb');
    expect(substituteOptionLine({ ...lunge!, weightPerSide: true }, 'lb')).toBe(
      'On wooden box (reverse box lunge) · 3 × 10 reps · 20 lb / side',
    );
  });
  it('is null with no note and no plan', () => {
    const planned = split(startLogFromWorkout(workout(), uuid, T0)).substituteOptions[0]!;
    // Split Squats has no targets yet: "3 sets · your pick" (board WB3).
    expect(substituteOptionLine(planned, 'lb')).toBe('3 sets · your pick');
    const empty = { ...planned, sets: [] as typeof planned.sets };
    expect(substituteOptionLine(empty, 'lb')).toBeNull();
  });
});

describe('the live view', () => {
  it('says nothing while they do the planned exercise, but names the substitute if it is taken', () => {
    const l = startLogFromWorkout(workout(), uuid, T0);
    expect(substituteStatus(split(l), false)).toBeNull();
    expect(chosenSubstituteNote(split(l))).toBeNull();
    expect(substitutesIfTakenLine(split(l))).toBe('Substitute if taken: Dumbbell Rear Lunge');
    expect(substitutesIfTakenLine(plank(l))).toBeNull();
  });

  it('"Doing the substitute (planned: Split Squats)" with its note; "Did the substitute" once finished', () => {
    const l = swapped(startLogFromWorkout(workout(), uuid, T0));
    expect(substituteStatus(split(l), false)).toEqual({ text: 'Doing the substitute', planned: 'Split Squats' });
    expect(substituteStatus(split(l), true)).toEqual({ text: 'Did the substitute', planned: 'Split Squats' });
    expect(chosenSubstituteNote(split(l))).toBe('On wooden box (reverse box lunge)');
    expect(substitutesIfTakenLine(split(l))).toBeNull();
    // The switch card then offers the planned exercise back.
    expect(otherSubstituteOptions(split(l)).map((o) => o.exerciseName)).toEqual(['Split Squats']);
  });

  it('Switch is refused once a set is done (as on the phone)', () => {
    const l = startLogFromWorkout(workout(), uuid, T0);
    const ticked = completeSet(l, split(l).sets[0]!.id, T0);
    expect(swapped(ticked)).toBe(ticked);
  });
});
