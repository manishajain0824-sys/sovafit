import { describe, expect, it } from 'vitest';
import { addLogExercise, addLogSet } from '../../src/logs/ops';
import { replayIds } from '../../src/logs/replay-ids';
import { startLogFromWorkout } from '../../src/logs/start';
import { chooseSubstitute } from '../../src/logs/substitutes';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { addStraightBlock, addSubstitute, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { fixtureWorkout, uuid } from './fixture';

// A save whose reply is lost is retried: the page takes the server's copy and re-applies its unsaved edits on top. Each
// edit must then add nothing a second time, even when another person's edit landed on the server in between.
const T = '2026-12-22T10:00:00.000Z';
const fresh = () => startLogFromWorkout(fixtureWorkout(), uuid, T);
const pick: ExercisePick = { id: uuid(), name: 'Face Pull', trackingType: 'weight_reps' };

describe('Add exercise (web)', () => {
  it('re-applied on a copy that already has it: one exercise', () => {
    const base = fresh();
    const ids = replayIds(uuid);
    const edit = (l: WorkoutLogDoc) => addLogExercise(l, pick, ids(), T);
    const server = edit(base);
    expect(edit(server).blocks).toHaveLength(base.blocks.length + 1);
    expect(edit(server)).toBe(server);
  });
  it('another person added a set between the lost save and the retry: both kept, exercise once', () => {
    const base = fresh();
    const ids = replayIds(uuid);
    const edit = (l: WorkoutLogDoc) => addLogExercise(l, pick, ids(), T);
    const landed = edit(base);
    const otherId = base.blocks[0]!.exercises[0]!.id;
    const server = addLogSet(landed, otherId, uuid, T);
    const retried = edit(server);
    expect(retried.blocks).toHaveLength(base.blocks.length + 1);
    expect(retried.blocks[0]!.exercises[0]!.sets).toHaveLength(base.blocks[0]!.exercises[0]!.sets.length + 1);
  });
  it('a second tap (new ids) still adds a second exercise', () => {
    const base = fresh();
    const a = addLogExercise(base, pick, replayIds(uuid)(), T);
    const b = addLogExercise(a, pick, replayIds(uuid)(), T);
    expect(b.blocks).toHaveLength(base.blocks.length + 2);
  });
});

describe('Add set (web) with another person\'s edit in between', () => {
  it('keeps their edit and adds the set once', () => {
    const base = fresh();
    const ex = base.blocks[0]!.exercises[0]!;
    const id = uuid();
    const edit = (l: WorkoutLogDoc) => addLogSet(l, ex.id, () => id, T);
    const landed = edit(base);
    const other = base.blocks[1]!.exercises[0]!.id;
    const server = addLogSet(landed, other, uuid, T);
    const retried = edit(server);
    expect(retried.blocks[0]!.exercises[0]!.sets).toHaveLength(ex.sets.length + 1);
    expect(retried.blocks[1]!.exercises[0]!.sets).toHaveLength(base.blocks[1]!.exercises[0]!.sets.length + 1);
  });
});

describe('Switch (web)', () => {
  const SPLIT: ExercisePick = { id: uuid(), name: 'Split Squats', trackingType: 'weight_reps' };
  const LUNGE: ExercisePick = { id: uuid(), name: 'Rear Lunge', trackingType: 'weight_reps' };
  const log = () => {
    let d = emptyWorkout(uuid, 'Lower');
    d = addStraightBlock(d, SPLIT, uuid, 3);
    const b = d.blocks[0]!;
    d = addSubstitute(d, b.id, b.exercises[0]!.id, LUNGE, uuid);
    return startLogFromWorkout(WorkoutDoc.parse(d), uuid, T);
  };
  it('re-applied on a copy that already switched: the same sets, not new ones', () => {
    const base = log();
    const ex = base.blocks[0]!.exercises[0]!;
    const sub = ex.substituteOptions[1]!.substituteId;
    const ids = replayIds(uuid);
    const edit = (l: WorkoutLogDoc) => chooseSubstitute(l, ex.id, sub, ids(), T);
    const server = edit(base);
    const retried = edit(server);
    expect(retried).toBe(server);
    expect(retried.blocks[0]!.exercises[0]!.sets.map((s) => s.id)).toEqual(server.blocks[0]!.exercises[0]!.sets.map((s) => s.id));
  });
  it('the run on a copy that did NOT get the switch builds the same set ids as the first run', () => {
    const base = log();
    const ex = base.blocks[0]!.exercises[0]!;
    const sub = ex.substituteOptions[1]!.substituteId;
    const ids = replayIds(uuid);
    const edit = (l: WorkoutLogDoc) => chooseSubstitute(l, ex.id, sub, ids(), T);
    expect(edit(base).blocks[0]!.exercises[0]!.sets.map((s) => s.id)).toEqual(edit(base).blocks[0]!.exercises[0]!.sets.map((s) => s.id));
  });
});
