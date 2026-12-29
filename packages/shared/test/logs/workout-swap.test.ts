import { describe, expect, it } from 'vitest';
import { addChoice, addSection, addStraightBlock, emptyWorkout } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { completeSet, finishLog, pickChoice, updateActual } from '../../src/logs/ops';
import { WorkoutLogDoc, parseWorkoutLogDocLenient } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import {
  canSwapFromPast,
  lastDoneLabel,
  pastWorkoutChoices,
  plannedSwapNote,
  swapStatusNote,
  swapHeadline,
  swapLogEmpty,
  copiedBlocks,
  swapLogFromPast,
  withUsableExercises,
} from '../../src/logs/workout-swap';
import { fixtureWorkout, uuid } from './fixture';

const NOW = '2026-11-29T15:00:00.000Z';
const PLANNED = '11111111-1111-4111-8111-111111111111';

/** A finished log of the fixture workout: every set of the straight block and the first superset round done. */
function finishedSource(): WorkoutLogDoc {
  let log = startLogFromWorkout(fixtureWorkout(), uuid, '2026-11-23T10:00:00.000Z');
  const straight = log.blocks[0]!.exercises[0]!;
  for (const s of straight.sets) {
    log = updateActual(log, s.id, { actualReps: 9, actualWeightKg: 62.5 });
    log = completeSet(log, s.id, '2026-11-23T10:10:00.000Z');
  }
  const [a, b] = log.blocks[1]!.exercises;
  log = updateActual(log, a!.sets[0]!.id, { actualReps: 10, actualWeightKg: 20 });
  log = completeSet(log, a!.sets[0]!.id, '2026-11-23T10:20:00.000Z');
  log = completeSet(log, b!.sets[0]!.id, '2026-11-23T10:21:00.000Z');
  return finishLog(log, '2026-11-23T10:45:00.000Z');
}

describe('swapLogFromPast on a rest day (nothing planned to replace)', () => {
  const source = finishedSource();
  const log = swapLogFromPast(source, null, uuid, NOW);

  it('repeats the past workout as an ordinary unplanned log: no swap, nothing marked Swapped', () => {
    expect(log).toMatchObject({ workoutId: null, name: source.name, status: 'in_progress', revision: 0 });
    expect('swap' in log).toBe(false);
    expect(WorkoutLogDoc.safeParse(log).success).toBe(true);
  });

  it('copies the same exercises and targets as a swap does', () => {
    const swap = swapLogFromPast(source, PLANNED, uuid, NOW);
    const shape = (l: WorkoutLogDoc) => l.blocks.map((b) => [b.kind, b.exercises.map((e) => [e.exerciseId, e.sets.map((s) => s.target)])]);
    expect(shape(log)).toEqual(shape(swap));
  });
});

describe('swapLogFromPast', () => {
  const source = finishedSource();
  const log = swapLogFromPast(source, PLANNED, uuid, NOW);
  const exercises = log.blocks.flatMap((b) => b.exercises);
  const sets = exercises.flatMap((e) => e.sets);

  it('starts a new, unplanned log in progress named after the past workout, recording the swap', () => {
    expect(log).toMatchObject({
      workoutId: null,
      name: source.name,
      status: 'in_progress',
      startedAt: NOW,
      lastActivityAt: NOW,
      finishedAt: null,
      autoFinished: false,
      revision: 0,
      notes: null,
      swap: { replacesWorkoutId: PLANNED, kind: 'past' },
    });
    expect(WorkoutLogDoc.safeParse(log).success).toBe(true);
  });

  it('copies the exercises, set counts and targets', () => {
    expect(log.blocks.map((b) => b.kind)).toEqual(['straight', 'superset']);
    expect(exercises.map((e) => e.exerciseId)).toEqual(source.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)));
    expect(exercises.map((e) => e.sets.length)).toEqual([5, 3, 3]);
    expect(sets.map((s) => [s.setType, s.target])).toEqual(
      source.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets.map((s) => [s.setType, s.target]))),
    );
  });

  it('never copies what was logged: no weights, reps or ticks', () => {
    for (const s of sets) {
      expect(s).toMatchObject({ actualReps: null, actualWeightKg: null, actualDurationS: null, actualDistanceM: null, completedAt: null });
    }
  });

  it('uses new ids and no links to the old plan', () => {
    const old = new Set([source.id, ...source.blocks.flatMap((b) => [b.id, ...b.exercises.flatMap((e) => [e.id, ...e.sets.map((s) => s.id)])])]);
    const ids = [log.id, ...log.blocks.flatMap((b) => [b.id, ...b.exercises.flatMap((e) => [e.id, ...e.sets.map((s) => s.id)])])];
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(old.has(id)).toBe(false);
    for (const e of exercises) {
      expect(e.plannedWorkoutExerciseId).toBeNull();
      expect(e.swappedFromExerciseId).toBeNull();
      expect(e.substituteOptions).toEqual([]);
      expect(e.swappedFrom).toBeUndefined();
    }
  });

  it('leaves out exercises the client never did, and a superset left with one becomes a straight block', () => {
    let src = startLogFromWorkout(fixtureWorkout(), uuid, '2026-11-20T10:00:00.000Z');
    const a = src.blocks[1]!.exercises[0]!;
    src = completeSet(src, a.sets[0]!.id, '2026-11-20T10:05:00.000Z');
    src = finishLog(src, '2026-11-20T10:30:00.000Z');
    const copy = swapLogFromPast(src, PLANNED, uuid, NOW);
    expect(copy.blocks).toHaveLength(1);
    expect(copy.blocks[0]!.kind).toBe('straight');
    expect(copy.blocks[0]!.exercises.map((e) => e.exerciseId)).toEqual([a.exerciseId]);
  });

  it('turns a pick-one group into the option they picked, and keeps sections', () => {
    let d = emptyWorkout(uuid, 'Picks');
    d = addSection(d, 'Main', uuid);
    d = addStraightBlock(d, { id: uuid(), name: 'Squat', trackingType: 'weight_reps' }, uuid);
    d = addChoice(d, [{ id: uuid(), name: 'Row', trackingType: 'weight_reps' }, { id: uuid(), name: 'Pulldown', trackingType: 'weight_reps' }], uuid);
    let src = startLogFromWorkout(WorkoutDoc.parse(d), uuid, '2026-11-20T10:00:00.000Z');
    const choice = src.blocks[1]!;
    const picked = choice.exercises[1]!;
    src = pickChoice(src, choice.id, picked.id, '2026-11-20T10:01:00.000Z');
    src = completeSet(src, src.blocks[0]!.exercises[0]!.sets[0]!.id, '2026-11-20T10:02:00.000Z');
    src = completeSet(src, picked.sets[0]!.id, '2026-11-20T10:03:00.000Z');
    src = finishLog(src, '2026-11-20T10:30:00.000Z');
    const copy = swapLogFromPast(src, PLANNED, uuid, NOW);
    expect(copy.blocks.map((b) => [b.kind, b.exercises.map((e) => e.exerciseName)])).toEqual([
      ['straight', ['Squat']],
      ['straight', ['Pulldown']],
    ]);
    expect(copy.sections.map((s) => s.name)).toEqual(['Main']);
    expect(copy.sections[0]!.id).not.toBe(src.sections[0]!.id);
    expect(copy.blocks.every((b) => b.sectionId === copy.sections[0]!.id)).toBe(true);
    expect(WorkoutLogDoc.safeParse(copy).success).toBe(true);
  });
});

describe('copiedBlocks', () => {
  it('is what the copy takes, in the source’s own blocks: done and usable exercises, a group left with one straight', () => {
    const source = finishedSource();
    const ss = source.blocks[1]!;
    const second = ss.exercises[1]!.id;
    const src = {
      blocks: [
        source.blocks[0]!,
        { ...ss, exercises: ss.exercises.map((e) => (e.id === second ? { ...e, sets: e.sets.map((s) => ({ ...s, completedAt: null })) } : e)) },
      ],
    };
    const blocks = copiedBlocks(src.blocks);
    expect(blocks.map((b) => [b.id, b.kind, b.exercises.map((e) => e.id)])).toEqual([
      [source.blocks[0]!.id, 'straight', [source.blocks[0]!.exercises[0]!.id]],
      [ss.id, 'straight', [ss.exercises[0]!.id]],
    ]);
    const gone = source.blocks[0]!.exercises[0]!.exerciseId;
    expect(copiedBlocks(src.blocks, (id) => id !== gone).map((b) => b.id)).toEqual([ss.id]);
  });
});

describe('exercises the client can no longer use', () => {
  const source = finishedSource();
  const [straight, ss] = source.blocks;
  const gone = straight!.exercises[0]!.exerciseId; // e.g. a custom exercise the coach deleted, or an earlier coach's
  const usable = (id: string) => id !== gone;

  it('are left out of the swapped-in log, so the save never refuses it', () => {
    const log = swapLogFromPast(source, PLANNED, uuid, NOW, usable);
    const ids = log.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId));
    expect(ids).not.toContain(gone);
    expect(ids).toEqual(ss!.exercises.map((e) => e.exerciseId));
    // The save's exercise check (exercise_usable_in on every exerciseId and swappedFromExerciseId) passes.
    const named = log.blocks.flatMap((b) => b.exercises.flatMap((e) => [e.exerciseId, ...(e.swappedFromExerciseId ? [e.swappedFromExerciseId] : [])]));
    expect(named.every(usable)).toBe(true);
    expect(WorkoutLogDoc.safeParse(log).success).toBe(true);
  });

  it('a superset left with one usable exercise becomes a straight block', () => {
    const second = ss!.exercises[1]!.exerciseId;
    const log = swapLogFromPast(source, PLANNED, uuid, NOW, (id) => id !== second);
    expect(log.blocks.map((b) => b.kind)).toEqual(['straight', 'straight']);
  });

  it('a past workout with nothing usable left is not offered', () => {
    const all = new Set(source.blocks.flatMap((b) => b.exercises.map((e) => e.exerciseId)));
    expect(canSwapFromPast(source, usable)).toBe(true);
    expect(canSwapFromPast(source, (id) => !all.has(id))).toBe(false);
    expect(canSwapFromPast(source)).toBe(true);
  });

  it('withUsableExercises drops list rows whose exercises are all unusable', () => {
    const rows = [
      { logId: 'a', exerciseIds: [gone] },
      { logId: 'b', exerciseIds: [gone, 'ok-1'] },
      { logId: 'c', exerciseIds: [] },
    ];
    expect(withUsableExercises(rows, usable).map((r) => r.logId)).toEqual(['b']);
  });
});

describe('swapLogEmpty', () => {
  it('is a blank unplanned log that records it was built instead of the planned workout', () => {
    const log = swapLogEmpty('Hotel gym', PLANNED, uuid, NOW);
    expect(log).toMatchObject({ workoutId: null, name: 'Hotel gym', blocks: [], swap: { replacesWorkoutId: PLANNED, kind: 'own' } });
    expect(WorkoutLogDoc.safeParse(log).success).toBe(true);
  });
});

describe('the swap key on a log', () => {
  const base = swapLogEmpty('Hotel gym', PLANNED, uuid, NOW);

  it('is optional: logs from before it read as before', () => {
    const { swap: _drop, ...old } = base;
    void _drop;
    const parsed = WorkoutLogDoc.parse(old);
    expect(parsed.swap).toBeUndefined();
  });

  it('an unreadable swap is dropped on a lenient read, never the whole log', () => {
    const parsed = parseWorkoutLogDocLenient({ ...base, swap: { replacesWorkoutId: 'nope', kind: 'teleport' } });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.swap).toBeUndefined();
  });
});

describe('pastWorkoutChoices', () => {
  const row = (logId: string, name: string, finishedAt: string) => ({ logId, name, finishedAt });

  it('lists newest first and shows a repeated name once, with its latest time', () => {
    const rows = [
      row('a', 'Lower Body A', '2026-11-27T10:00:00Z'),
      row('b', 'Monday Upper', '2026-11-23T10:00:00Z'),
      row('c', 'monday upper ', '2026-11-28T10:00:00Z'),
      row('d', 'Full Body Circuit', '2026-11-14T10:00:00Z'),
      row('e', 'Lower Body A', '2026-11-20T10:00:00Z'),
    ];
    expect(pastWorkoutChoices(rows).map((r) => r.logId)).toEqual(['c', 'a', 'd']);
  });

  it('keeps at most the limit', () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(`l${i}`, `W ${i}`, `2026-11-${String(28 - (i % 28)).padStart(2, '0')}T10:00:00Z`));
    expect(pastWorkoutChoices(rows, 5)).toHaveLength(5);
  });

  it('is empty for no history', () => {
    expect(pastWorkoutChoices([])).toEqual([]);
  });
});

describe('lastDoneLabel', () => {
  it('says today and yesterday', () => {
    expect(lastDoneLabel('2026-11-29T09:00:00Z', NOW, 'UTC')).toBe('Last done today');
    expect(lastDoneLabel('2026-11-28T09:00:00Z', NOW, 'UTC')).toBe('Last done yesterday');
  });
  it('says the weekday and date within the week, else the date', () => {
    expect(lastDoneLabel('2026-11-23T09:00:00Z', NOW, 'UTC')).toBe('Last done Mon 23');
    expect(lastDoneLabel('2026-11-14T09:00:00Z', NOW, 'UTC')).toBe('Last done 14 Nov');
    expect(lastDoneLabel('2025-12-30T09:00:00Z', NOW, 'UTC')).toBe('Last done 30 Dec 2025');
  });
  it('uses the given time zone', () => {
    // 1 am on the 29th in UTC is still the 28th in New York.
    expect(lastDoneLabel('2026-11-29T01:00:00Z', NOW, 'America/New_York')).toBe('Last done yesterday');
  });
});

describe('swapHeadline', () => {
  it('a past workout swapped in', () => {
    expect(swapHeadline('Monday Upper', { kind: 'past', plannedName: 'Corrective – Luis' })).toEqual({
      title: 'Swapped Corrective – Luis for Monday Upper',
      note: null,
    });
  });
  it('built their own', () => {
    expect(swapHeadline('Hotel gym workout', { kind: 'own', plannedName: 'Lower Body A' })).toEqual({
      title: 'Built their own: Hotel gym workout',
      note: 'Lower Body A was planned',
    });
  });
  it('the planned workout was deleted since', () => {
    expect(swapHeadline('Monday Upper', { kind: 'past', plannedName: null })).toEqual({ title: 'Swapped in: Monday Upper', note: null });
    expect(swapHeadline('Hotel gym', { kind: 'own', plannedName: null })).toEqual({ title: 'Built their own: Hotel gym', note: null });
  });
});

describe('plannedSwapNote', () => {
  const TODAY = '2026-12-02';
  it('a swap chosen for today or later is not done yet', () => {
    const note = { chip: 'Swapped · not done yet', line: 'Client swapped to Upper B', spoken: 'Swapped, not done yet: client swapped to Upper B', past: false };
    expect(plannedSwapNote('Upper B', TODAY, TODAY)).toEqual(note);
    expect(plannedSwapNote('Upper B', '2026-12-03', TODAY)).toEqual(note);
  });
  it('a swap chosen for an earlier day was not done', () => {
    expect(plannedSwapNote('Upper B', '2026-12-01', TODAY)).toEqual({
      chip: 'Swapped · not done',
      line: 'Client swapped to Upper B',
      spoken: 'Swapped, not done: client swapped to Upper B',
      past: true,
    });
  });
});

describe('swapStatusNote', () => {
  const TODAY = '2026-12-02';
  it('a swap not done yet reads like plannedSwapNote', () => {
    expect(swapStatusNote({ name: 'Upper B', logId: null }, TODAY, TODAY)).toEqual({ ...plannedSwapNote('Upper B', TODAY, TODAY), done: false });
    expect(swapStatusNote({ name: 'Upper B', logId: null }, '2026-12-01', TODAY)).toEqual({ ...plannedSwapNote('Upper B', '2026-12-01', TODAY), done: false });
  });
  it('a swap done: "Swapped · done", never Missed, whatever the day', () => {
    const note = { chip: 'Swapped · done', line: 'Client swapped to Upper B', spoken: 'Swapped, done: client swapped to Upper B', past: false, done: true };
    expect(swapStatusNote({ name: 'Upper B', logId: 'log-1' }, TODAY, TODAY)).toEqual(note);
    expect(swapStatusNote({ name: 'Upper B', logId: 'log-1' }, '2026-12-01', TODAY)).toEqual({ ...note, past: true });
  });
  it('built their own', () => {
    expect(swapStatusNote({ name: 'Hotel gym', logId: 'log-1', own: true }, TODAY, TODAY)).toEqual({
      chip: 'Swapped · done',
      line: 'Client built their own: Hotel gym',
      spoken: 'Swapped, done: client built their own: Hotel gym',
      past: false,
      done: true,
    });
  });
});
