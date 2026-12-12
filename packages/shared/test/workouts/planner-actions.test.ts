import { describe, expect, it } from 'vitest';
import { addSection, addStraightBlock, addSuperset, emptyWorkout, moveBlockToSection, MAX_BLOCKS } from '../../src/workouts/doc-ops';
import { duplicateRow, moveRowToDoc, renameDoc, shiftRow } from '../../src/workouts/planner-actions';
import { WorkoutDoc } from '../../src/workouts/schema';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let counter = 9000;
const makeId = () => ID(++counter);
const pick = (n: number) => ({ id: ID(n), name: `Exercise ${n}`, trackingType: 'weight_reps' as const });
const valid = (d: WorkoutDoc) => expect(WorkoutDoc.safeParse(d).success).toBe(true);
const names = (d: WorkoutDoc) => d.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseName));

function three() {
  let d = emptyWorkout(makeId, 'Upper');
  for (const n of [1, 2, 3]) d = addStraightBlock(d, pick(n), makeId);
  return d;
}

describe('renameDoc', () => {
  it('trims, and ignores an empty or too long name', () => {
    const d = three();
    expect(renameDoc(d, '  Push  ').name).toBe('Push');
    expect(renameDoc(d, '   ')).toBe(d);
    expect(renameDoc(d, 'x'.repeat(101))).toBe(d);
    expect(renameDoc(d, 'Upper')).toBe(d);
  });
});

describe('duplicateRow', () => {
  it('puts a copy with new ids right under the exercise', () => {
    const d = three();
    const b = d.blocks[0]!;
    const next = duplicateRow(d, b.id, b.exercises[0]!.id, makeId);
    expect(names(next)).toEqual(['Exercise 1', 'Exercise 1', 'Exercise 2', 'Exercise 3']);
    const ids = next.blocks.flatMap((x) => [x.id, ...x.exercises.flatMap((e) => [e.id, ...e.sets.map((s) => s.id)])]);
    expect(new Set(ids).size).toBe(ids.length);
    valid(next);
  });
  it('copies one exercise of a superset as its own block, in the same section', () => {
    let d = addSection(emptyWorkout(makeId, 'W'), 'Main', makeId);
    d = addSuperset(d, [pick(1), pick(2)], makeId);
    d = moveBlockToSection(d, d.blocks[0]!.id, d.sections[0]!.id);
    const b = d.blocks[0]!;
    const next = duplicateRow(d, b.id, b.exercises[1]!.id, makeId);
    expect(next.blocks).toHaveLength(2);
    expect(next.blocks[1]!.kind).toBe('straight');
    expect(next.blocks[1]!.sectionId).toBe(d.sections[0]!.id);
    expect(next.blocks[0]).toBe(b);
    valid(next);
  });
  it('does nothing for an unknown row or a full workout', () => {
    const d = three();
    expect(duplicateRow(d, d.blocks[0]!.id, 'nope', makeId)).toBe(d);
    let full = emptyWorkout(makeId, 'F');
    for (let i = 0; i < MAX_BLOCKS; i++) full = addStraightBlock(full, pick(i + 1), makeId);
    expect(duplicateRow(full, full.blocks[0]!.id, full.blocks[0]!.exercises[0]!.id, makeId)).toBe(full);
  });
});

describe('moveRowToDoc', () => {
  it('takes the exercise out of one workout and adds it, with new ids, to the end of the other', () => {
    const from = three();
    const to = addStraightBlock(emptyWorkout(makeId, 'Lower'), pick(9), makeId);
    const b = from.blocks[1]!;
    const r = moveRowToDoc(from, to, b.id, b.exercises[0]!.id, makeId)!;
    expect(names(r.from)).toEqual(['Exercise 1', 'Exercise 3']);
    expect(names(r.to)).toEqual(['Exercise 9', 'Exercise 2']);
    expect(r.to.blocks[1]!.id).not.toBe(b.id);
    valid(r.from);
    valid(r.to);
  });
  it('goes into the last section when the target has sections', () => {
    const from = three();
    let to = addSection(emptyWorkout(makeId, 'Lower'), 'Main', makeId);
    to = addStraightBlock(to, pick(8), makeId);
    to = moveBlockToSection(to, to.blocks[0]!.id, to.sections[0]!.id);
    const r = moveRowToDoc(from, to, from.blocks[0]!.id, from.blocks[0]!.exercises[0]!.id, makeId)!;
    expect(r.to.blocks.at(-1)!.sectionId).toBe(to.sections.at(-1)!.id);
    valid(r.to);
  });
  it('removes a superset member and keeps the rest of the superset', () => {
    const from = addSuperset(emptyWorkout(makeId, 'S'), [pick(1), pick(2), pick(3)], makeId);
    const b = from.blocks[0]!;
    const r = moveRowToDoc(from, emptyWorkout(makeId, 'T'), b.id, b.exercises[0]!.id, makeId)!;
    expect(names(r.from)).toEqual(['Exercise 2', 'Exercise 3']);
    expect(names(r.to)).toEqual(['Exercise 1']);
    valid(r.from);
  });
  it('returns null when the target is full or the row is unknown', () => {
    let full = emptyWorkout(makeId, 'F');
    for (let i = 0; i < MAX_BLOCKS; i++) full = addStraightBlock(full, pick(i + 1), makeId);
    const from = three();
    expect(moveRowToDoc(from, full, from.blocks[0]!.id, from.blocks[0]!.exercises[0]!.id, makeId)).toBeNull();
    expect(moveRowToDoc(from, emptyWorkout(makeId, 'T'), from.blocks[0]!.id, 'nope', makeId)).toBeNull();
  });
});

describe('shiftRow', () => {
  it('moves a row up or down, and stops at the ends', () => {
    const d = three();
    const second = d.blocks[1]!.id;
    expect(names(shiftRow(d, second, -1))).toEqual(['Exercise 2', 'Exercise 1', 'Exercise 3']);
    expect(names(shiftRow(d, second, 1))).toEqual(['Exercise 1', 'Exercise 3', 'Exercise 2']);
    expect(shiftRow(d, d.blocks[0]!.id, -1)).toBe(d);
    expect(shiftRow(d, d.blocks[2]!.id, 1)).toBe(d);
  });
});
