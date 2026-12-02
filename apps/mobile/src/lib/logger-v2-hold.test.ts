import { WorkoutDoc, completeSet, startLogFromWorkout, type Stop, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { holdStop, stepOnScreen, type HeldStop } from './logger-v2-hold';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const set = () => ({ id: uuid(), setType: 'normal', targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 20, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 60, note: null });
const exercise = (name: string) => ({ id: uuid(), exerciseId: uuid(), exerciseName: name, trackingType: 'weight_reps', note: null, sets: [set(), set(), set()] });

/** Page 0: a 2-exercise superset × 3 rounds; page 1: a single exercise. */
function fresh(): WorkoutLogDoc {
  const doc = WorkoutDoc.parse({
    id: uuid(),
    name: 'Upper',
    notes: null,
    blocks: [
      { id: uuid(), kind: 'superset', exercises: [exercise('Hanging Leg Raise'), exercise('Toe Touchers')] },
      { id: uuid(), kind: 'straight', exercises: [exercise('Dumbbell Bench Press')] },
    ],
  });
  return startLogFromWorkout(doc, uuid, '2026-12-01T10:00:00.000Z');
}
const ORDER = [0, 1];
const T = (m: number) => `2026-12-01T10:${String(m).padStart(2, '0')}:00.000Z`;
const tick = (l: WorkoutLogDoc, e: number, s: number, m: number) => completeSet(l, l.blocks[0].exercises[e].sets[s].id, T(m));

/** Runs the screen's rule over a series of logs, holding what it says to hold (as the component does). */
function screen(logs: WorkoutLogDoc[], start: HeldStop | null = null): Array<Stop | null> {
  let held = start;
  return logs.map((l) => {
    const r = stepOnScreen(held, l, ORDER, 0);
    if (r.hold) held = r.hold;
    return r.at;
  });
}

describe('the step on screen (a superset opened without a chosen step)', () => {
  it('opens at the opening step, then holds it while sets are ticked (no jump without the advance)', () => {
    let l = fresh();
    const logs = [l];
    l = tick(l, 0, 0, 1);
    logs.push(l);
    l = tick(l, 1, 0, 2);
    logs.push(l);
    expect(screen(logs)).toEqual([
      { blockIndex: 0, exerciseIndex: 0, round: 1 },
      { blockIndex: 0, exerciseIndex: 0, round: 1 },
      { blockIndex: 0, exerciseIndex: 0, round: 1 },
    ]);
  });
  it('resumed mid-superset: opens after the last tick, and the last tick never snaps back to round 1', () => {
    // Resumed with round 3's second set still open: opens there.
    let resumed = fresh();
    for (let s = 0; s < 2; s += 1) resumed = tick(tick(resumed, 0, s, s * 2 + 1), 1, s, s * 2 + 2);
    resumed = tick(resumed, 0, 2, 5);
    const done = tick(resumed, 1, 2, 6);
    expect(screen([resumed, done])).toEqual([
      { blockIndex: 0, exerciseIndex: 1, round: 3 },
      { blockIndex: 0, exerciseIndex: 1, round: 3 },
    ]);
    // What the old code showed (the opening step worked out again): round 1, exercise 1.
    expect(stepOnScreen(null, done, ORDER, 0).at).toEqual({ blockIndex: 0, exerciseIndex: 0, round: 1 });
  });
  it('a step held for this page is kept; a step for another page means the page was entered again', () => {
    const l = fresh();
    const held = holdStop(l, { blockIndex: 0, exerciseIndex: 1, round: 2 });
    expect(stepOnScreen(held, l, ORDER, 0)).toEqual({ at: { blockIndex: 0, exerciseIndex: 1, round: 2 }, hold: null });
    expect(stepOnScreen(holdStop(l, { blockIndex: 1, exerciseIndex: 0, round: 1 }), l, ORDER, 0).hold).toEqual({ stop: { blockIndex: 0, exerciseIndex: 0, round: 1 }, blockId: l.blocks[0].id });
  });
  it('held by block id: removing an earlier block never shows a stale step', () => {
    // Three pages: a single exercise, the superset, then another single.
    const base = fresh();
    const single = { ...base.blocks[1], id: uuid() };
    const l: WorkoutLogDoc = { ...base, blocks: [single, base.blocks[0], base.blocks[1]] };
    const held = holdStop(l, { blockIndex: 1, exerciseIndex: 1, round: 2 })!;
    expect(held.blockId).toBe(base.blocks[0].id);
    // The first block is removed: the superset is now block 0, and the page showing it is page 0.
    const after: WorkoutLogDoc = { ...l, blocks: l.blocks.slice(1) };
    const moved = stepOnScreen(held, after, [0, 1], 0);
    expect(moved.at).toEqual({ blockIndex: 0, exerciseIndex: 1, round: 2 });
    expect(moved.hold).toEqual({ stop: { blockIndex: 0, exerciseIndex: 1, round: 2 }, blockId: base.blocks[0].id });
    // Position 1 now holds a different block (the single): the held superset step is NOT reused there.
    const other = stepOnScreen(held, after, [0, 1], 1);
    expect(other.at).toEqual({ blockIndex: 1, exerciseIndex: 0, round: 1 });
    expect(other.hold?.blockId).toBe(base.blocks[1].id);
  });
});
