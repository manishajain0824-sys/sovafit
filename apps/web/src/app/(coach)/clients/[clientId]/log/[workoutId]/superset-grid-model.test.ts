import { describe, expect, it } from 'vitest';
import { addLogDrop, addStraightBlock, completeSet, emptyWorkout, joinWithNext, removeLogSets, setRemoval, startLogFromWorkout, type WorkoutLogDoc } from '@caltracker/shared';
import { neighbourRowKey, rowTick, supersetGridRows } from './superset-grid-model';

let n = 0;
const makeId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const T = '2026-11-10T10:00:00.000Z';

/** A 3-exercise superset, 3 rounds each. */
function started(): WorkoutLogDoc {
  let w = emptyWorkout(makeId, 'Arms');
  for (const name of ['Lateral Raise', 'Bicep Curl', 'Skullcrusher']) w = addStraightBlock(w, { id: makeId(), name, trackingType: 'weight_reps' }, makeId);
  w = joinWithNext(w, w.blocks[0]!.id, makeId);
  w = joinWithNext(w, w.blocks[0]!.id, makeId);
  return startLogFromWorkout(w, makeId, T);
}

describe('supersetGridRows', () => {
  it('puts each round on one row, one cell per exercise', () => {
    const l = started();
    const rows = supersetGridRows(l.blocks[0]!);
    expect(rows.map((r) => r.label)).toEqual(['1', '2', '3']);
    expect(rows[0]!.cells.map((c) => c?.set.id)).toEqual(l.blocks[0]!.exercises.map((e) => e.sets[0]!.id));
  });

  it('adds a drop row after its round, filled only where the exercise has that drop', () => {
    let l = started();
    const curl = l.blocks[0]!.exercises[1]!;
    l = addLogDrop(l, curl.id, curl.sets[0]!.id, () => 'drop-1', T);
    const rows = supersetGridRows(l.blocks[0]!);
    expect(rows.map((r) => [r.label, r.kind, r.round])).toEqual([
      ['1', 'normal', 1],
      ['D', 'drop', 1],
      ['2', 'normal', 2],
      ['3', 'normal', 3],
    ]);
    expect(rows[1]!.cells.map((c) => c?.set.id ?? null)).toEqual([null, 'drop-1', null]);
    expect(rows[1]!.cells[1]!.setIndex).toBe(1);
  });

  it('leaves a gap where an exercise has fewer rounds', () => {
    let l = started();
    const skull = l.blocks[0]!.exercises[2]!;
    l = removeLogSets(l, [setRemoval(skull, skull.sets[2]!.id)!], T);
    const rows = supersetGridRows(l.blocks[0]!);
    expect(rows[2]!.cells[2]).toBeNull();
  });
});

describe('rowTick', () => {
  it('is open, mixed or done by the sets in the row', () => {
    let l = started();
    const ids = l.blocks[0]!.exercises.map((e) => e.sets[0]!.id);
    expect(rowTick(supersetGridRows(l.blocks[0]!)[0]!)).toBe('open');
    l = completeSet(l, ids[0]!, T);
    expect(rowTick(supersetGridRows(l.blocks[0]!)[0]!)).toBe('mixed');
    for (const id of ids.slice(1)) l = completeSet(l, id, T);
    expect(rowTick(supersetGridRows(l.blocks[0]!)[0]!)).toBe('done');
  });
});

describe('warm-ups', () => {
  it('get their own W rows first and never shift the working rounds', () => {
    const l = started();
    const b = l.blocks[0]!;
    const warm = { ...b.exercises[0]!.sets[0]!, id: 'warm', setType: 'warmup' as const };
    const block = { ...b, exercises: [{ ...b.exercises[0]!, sets: [warm, ...b.exercises[0]!.sets] }, ...b.exercises.slice(1)] };
    const rows = supersetGridRows(block);
    expect(rows.map((r) => [r.label, r.round])).toEqual([
      ['W', null],
      ['1', 1],
      ['2', 2],
      ['3', 3],
    ]);
    expect(rows[0]!.cells.map((c) => c?.set.id ?? null)).toEqual(['warm', null, null]);
    expect(rows[1]!.cells.map((c) => c?.set.id)).toEqual(block.exercises.map((e) => e.sets.find((s) => s.setType === 'normal')!.id));
  });
});

describe('neighbourRowKey', () => {
  it('is the next row, else the one before', () => {
    const rows = supersetGridRows(started().blocks[0]!);
    expect(neighbourRowKey(rows, rows[0]!.key)).toBe(rows[1]!.key);
    expect(neighbourRowKey(rows, rows[2]!.key)).toBe(rows[1]!.key);
  });
});
