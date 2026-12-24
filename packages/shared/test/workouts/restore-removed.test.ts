import { describe, expect, it } from 'vitest';
import {
  addChoice,
  addChoiceOption,
  addExerciseToSuperset,
  addSection,
  addStraightBlock,
  addSuperset,
  editSet,
  emptyWorkout,
  moveBlockToSection,
  removeBlock,
  removeExercise,
} from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { removedLabel, restoreProblem, restoreRemoved } from '../../src/workouts/restore-removed';
import { WorkoutDoc } from '../../src/workouts/schema';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let counter = 5000;
const makeId = () => ID(++counter);
const pick = (n: number): ExercisePick => ({ id: ID(n), name: `Exercise ${n}`, trackingType: 'weight_reps' });
const valid = (d: unknown) => WorkoutDoc.parse(d);

function base() {
  let d = emptyWorkout(makeId, 'Upper A');
  d = addStraightBlock(d, pick(1), makeId);
  d = addSuperset(d, [pick(2), pick(3)], makeId);
  d = addStraightBlock(d, pick(4), makeId);
  return valid(d);
}

describe('restoreRemoved: whole blocks', () => {
  it('puts a removed block back at its place with the same ids, sets and values', () => {
    let d = base();
    const b = d.blocks[1]!;
    d = valid(editSet(d, b.id, b.exercises[0]!.id, b.exercises[0]!.sets[0]!.id, { targetWeightKg: 77 }));
    const after = removeBlock(d, d.blocks[1]!.id);
    expect(restoreRemoved(after, d, b.id, null)).toEqual(d);
  });

  it('keeps edits made elsewhere after the removal', () => {
    const d = base();
    const target = d.blocks[1]!;
    const gone = removeBlock(d, target.id);
    const other = gone.blocks[0]!;
    const edited = editSet(gone, other.id, other.exercises[0]!.id, other.exercises[0]!.sets[0]!.id, { targetWeightKg: 55 });
    const out = restoreRemoved(edited, d, target.id, null);
    expect(out.blocks.map((x) => x.id)).toEqual(d.blocks.map((x) => x.id));
    expect(out.blocks[0]!.exercises[0]!.sets[0]!.targetWeightKg).toBe(55);
    expect(out.blocks[1]).toEqual(target);
  });

  it('restores the first and the last block', () => {
    const d = base();
    for (const i of [0, 2]) {
      const id = d.blocks[i]!.id;
      expect(restoreRemoved(removeBlock(d, id), d, id, null)).toEqual(d);
    }
  });

  it('brings back a section that vanished with its last block, in its place', () => {
    let d = base();
    d = addSection(d, 'Warm-up', makeId);
    d = addSection(d, 'Finisher', makeId);
    const [s1, s2] = d.sections;
    const [first, , third] = d.blocks.map((b) => b.id);
    d = moveBlockToSection(d, first!, s1!.id);
    d = moveBlockToSection(d, third!, s2!.id);
    d = valid(d);
    const id = d.blocks.find((b) => b.sectionId === s1!.id)!.id;
    const gone = removeBlock(d, id);
    expect(gone.sections).toHaveLength(1);
    const out = restoreRemoved(gone, d, id, null);
    expect(out.sections.map((s) => s.id)).toEqual([s1!.id, s2!.id]);
    expect(out.blocks.map((b) => b.id)).toEqual(d.blocks.map((b) => b.id));
    expect(valid(out)).toBeTruthy();
  });

  it('is a no-op when the block is already back', () => {
    const d = base();
    expect(restoreRemoved(d, d, d.blocks[0]!.id, null)).toBe(d);
  });
});

describe('restoreRemoved: one exercise', () => {
  it('puts a superset member back (last one: rest goes back too)', () => {
    const d = base();
    const sb = d.blocks[1]!;
    const gone = removeExercise(d, sb.id, sb.exercises[1]!.id);
    expect(gone.blocks[1]!.kind).toBe('straight');
    expect(restoreRemoved(gone, d, sb.id, sb.exercises[1]!.id)).toEqual(d);
  });

  it('puts back the first member of a three-exercise superset in place', () => {
    let d = base();
    d = valid(addExerciseToSuperset(d, d.blocks[1]!.id, pick(9), makeId));
    const sb = d.blocks[1]!;
    const gone = removeExercise(d, sb.id, sb.exercises[0]!.id);
    expect(restoreRemoved(gone, d, sb.id, sb.exercises[0]!.id)).toEqual(d);
  });

  it('keeps later edits to the other exercise, and its rest if the coach changed it', () => {
    const d = base();
    const sb = d.blocks[1]!;
    const gone = removeExercise(d, sb.id, sb.exercises[1]!.id);
    const keep = gone.blocks[1]!.exercises[0]!;
    const edited = editSet(gone, sb.id, keep.id, keep.sets[0]!.id, { targetWeightKg: 42, restSeconds: 30 });
    const out = restoreRemoved(edited, d, sb.id, sb.exercises[1]!.id);
    const ex = out.blocks[1]!.exercises;
    expect(ex.map((e) => e.id)).toEqual(sb.exercises.map((e) => e.id));
    expect(ex[0]!.sets[0]!.targetWeightKg).toBe(42);
    expect(ex[0]!.sets[0]!.restSeconds).toBe(30);
    expect(ex[1]).toEqual(sb.exercises[1]);
    expect(out.blocks[1]!.kind).toBe('superset');
  });

  it('puts an option back into a pick-one group', () => {
    let d = emptyWorkout(makeId, 'X');
    d = valid(addChoice(d, [pick(1), pick(2), pick(3)], makeId));
    const cb = d.blocks[0]!;
    const gone = removeExercise(d, cb.id, cb.exercises[1]!.id);
    expect(restoreRemoved(gone, d, cb.id, cb.exercises[1]!.id)).toEqual(d);
  });

  it('puts back a pick-one group whole, and a lone exercise as its block', () => {
    let d = emptyWorkout(makeId, 'X');
    d = valid(addChoice(d, [pick(1), pick(2)], makeId));
    d = valid(addStraightBlock(d, pick(3), makeId));
    const [c, s] = d.blocks;
    expect(restoreRemoved(removeBlock(d, c!.id), d, c!.id, null)).toEqual(d);
    expect(restoreRemoved(removeExercise(d, s!.id, s!.exercises[0]!.id), d, s!.id, s!.exercises[0]!.id)).toEqual(d);
  });

  it('when its block is gone, comes back as a block of its own', () => {
    const d = base();
    const sb = d.blocks[1]!;
    const gone = removeBlock(removeExercise(d, sb.id, sb.exercises[1]!.id), sb.id);
    const out = restoreRemoved(gone, d, sb.id, sb.exercises[1]!.id);
    expect(out.blocks).toHaveLength(d.blocks.length);
    expect(out.blocks.flatMap((b) => b.exercises.map((e) => e.id))).toContain(sb.exercises[1]!.id);
    expect(valid(out)).toBeTruthy();
  });
});

describe('removedLabel', () => {
  it('names an exercise, a superset and a pick-one group', () => {
    let d = base();
    d = valid(addChoice(d, [pick(5), pick(6)], makeId));
    const [a, sup, , ch] = d.blocks;
    expect(removedLabel(d, a!.id, null)).toBe('Removed Exercise 1');
    expect(removedLabel(d, sup!.id, null)).toBe('Removed superset');
    expect(removedLabel(d, sup!.id, sup!.exercises[1]!.id)).toBe('Removed Exercise 3');
    expect(removedLabel(d, ch!.id, null)).toBe('Removed pick-one group');
  });
});

describe('restoreRemoved never passes a limit', () => {
  it('a full workout (30 blocks) takes no block back: the same document', () => {
    let d = emptyWorkout(makeId, 'Full');
    for (let i = 0; i < 30; i++) d = addStraightBlock(d, pick(100 + i), makeId);
    d = valid(d);
    const gone = removeBlock(d, d.blocks[5]!.id);
    const refill = addStraightBlock(gone, pick(200), makeId);
    expect(refill.blocks).toHaveLength(30);
    expect(restoreRemoved(refill, d, d.blocks[5]!.id, null)).toBe(refill);
    expect(restoreProblem(refill, d, d.blocks[5]!.id, null)).toBe('blocks');
    expect(restoreProblem(gone, d, d.blocks[5]!.id, null)).toBeNull();
    // Already back: nothing to do, and nothing to complain about.
    expect(restoreProblem(d, d, d.blocks[5]!.id, null)).toBeNull();
  });

  it('a pick-one group already at 5 options takes no sixth back', () => {
    let d = emptyWorkout(makeId, 'X');
    d = valid(addChoice(d, [pick(1), pick(2), pick(3), pick(4), pick(5)], makeId));
    const cb = d.blocks[0]!;
    const gone = removeExercise(d, cb.id, cb.exercises[4]!.id);
    const refilled = valid(addChoiceOption(gone, cb.id, pick(6), makeId));
    expect(restoreRemoved(refilled, d, cb.id, cb.exercises[4]!.id)).toBe(refilled);
  });

  it('whatever it restores still parses with the workout schema', () => {
    const d = base();
    const sb = d.blocks[1]!;
    for (const out of [
      restoreRemoved(removeBlock(d, sb.id), d, sb.id, null),
      restoreRemoved(removeExercise(d, sb.id, sb.exercises[1]!.id), d, sb.id, sb.exercises[1]!.id),
    ]) expect(WorkoutDoc.safeParse(out).success).toBe(true);
  });
});
