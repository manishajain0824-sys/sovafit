import { describe, expect, it } from 'vitest';
import {
  addChoice,
  addChoiceOption,
  addSet,
  addStraightBlock,
  addStraightBlocks,
  emptyWorkout,
  exerciseRestOff,
  keepRestOff,
  restOffForNewExercises,
  setExerciseRest,
} from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';

// #38: in the coach's builder a new exercise starts with Rest off; the coach turns it on per exercise.
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let counter = 7000;
const makeId = () => ID(++counter);
const pick = (n: number): ExercisePick => ({ id: ID(n), name: `Exercise ${n}`, trackingType: 'weight_reps' });

describe('restOffForNewExercises', () => {
  it('adds every exercise that is new in `after`, and keeps the ones already off', () => {
    const before = addStraightBlock(emptyWorkout(makeId, 'W'), pick(1), makeId, 1);
    const old = before.blocks[0]!.exercises[0]!.id;
    const after = addStraightBlocks(before, [pick(2), pick(3)], makeId, 1);
    const fresh = after.blocks.slice(1).map((b) => b.exercises[0]!.id);
    const off = restOffForNewExercises(before, after, new Set(['kept']));
    expect([...off].sort()).toEqual(['kept', ...fresh].sort());
    expect(off.has(old)).toBe(false);
  });

  it('covers a pick-one group and a new option in it', () => {
    const before = emptyWorkout(makeId, 'W');
    const choice = addChoice(before, [pick(1), pick(2)], makeId, 1);
    const off = restOffForNewExercises(before, choice, new Set());
    expect(off.size).toBe(2);
    const more = addChoiceOption(choice, choice.blocks[0]!.id, pick(3), makeId, 1);
    expect(restOffForNewExercises(choice, more, off).size).toBe(3);
  });

  it('returns the same set when nothing is new (a swap or an edit)', () => {
    const d = addStraightBlock(emptyWorkout(makeId, 'W'), pick(1), makeId, 1);
    const off = new Set<string>();
    expect(restOffForNewExercises(d, d, off)).toBe(off);
  });

  it('with keepRestOff: a new exercise and its next "+ Set" rest 0, so Rest reads off; turning it on gives 1:30', () => {
    const before = emptyWorkout(makeId, 'W');
    const added = addStraightBlock(before, pick(1), makeId, 1);
    const off = restOffForNewExercises(before, added, new Set());
    let d = keepRestOff(added, off);
    const b = d.blocks[0]!;
    const ex = b.exercises[0]!;
    expect(ex.sets.map((s) => s.restSeconds)).toEqual([0]);
    expect(exerciseRestOff(b, 0)).toBe(true);
    d = keepRestOff(addSet(d, b.id, ex.id, makeId), off);
    expect(d.blocks[0]!.exercises[0]!.sets.map((s) => s.restSeconds)).toEqual([0, 0]);
    d = setExerciseRest(d, b.id, ex.id, true);
    expect(d.blocks[0]!.exercises[0]!.sets.map((s) => s.restSeconds)).toEqual([90, 90]);
  });
});
