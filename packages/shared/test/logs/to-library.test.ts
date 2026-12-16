import { describe, expect, it } from 'vitest';
import { loggedWorkoutDoc } from '../../src/logs/to-library';
import { WorkoutLogDoc } from '../../src/logs/schema';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

const DONE = '2026-12-07T10:00:00Z';
const target = (over: Record<string, unknown> = {}) => ({
  repsMin: 8,
  repsMax: 10,
  weightKg: 50,
  durationS: null,
  distanceM: null,
  toFailure: false,
  restSeconds: 120,
  ...over,
});
const set = (over: Record<string, unknown> = {}) => ({
  id: uuid(),
  setType: 'normal',
  target: target(),
  actualReps: 10,
  actualWeightKg: 50,
  actualDurationS: null,
  actualDistanceM: null,
  completedAt: DONE,
  ...over,
});
const ex = (name: string, sets: unknown[], over: Record<string, unknown> = {}) => ({
  id: uuid(),
  exerciseId: uuid(),
  exerciseName: name,
  trackingType: 'weight_reps',
  plannedWorkoutExerciseId: uuid(),
  swappedFromExerciseId: null,
  note: null,
  sets,
  ...over,
});
const log = (blocks: unknown[], sections: unknown[] = [], status = 'completed') =>
  WorkoutLogDoc.parse({
    id: uuid(),
    workoutId: uuid(),
    name: 'Monday Upper',
    status,
    startedAt: DONE,
    finishedAt: status === 'completed' ? DONE : null,
    lastActivityAt: DONE,
    autoFinished: false,
    revision: 1,
    notes: 'Knee a bit sore today',
    sections,
    blocks,
  });

describe('loggedWorkoutDoc: a done workout as a new Library workout (what was actually done)', () => {
  it('turns each done set into a planned set with the actual reps and weight, and drops sets not done', () => {
    const l = log([
      {
        id: uuid(),
        kind: 'straight',
        exercises: [
          ex('Bench Press', [
            set({ setType: 'warmup', actualReps: 12, actualWeightKg: 20 }),
            set({ actualReps: 9, actualWeightKg: 60 }),
            set({ completedAt: null, actualReps: null, actualWeightKg: null }),
          ], { note: 'Pause at the chest', tempo: '3-1-1-0' }),
        ],
      },
    ]);
    const out = loggedWorkoutDoc(l, uuid);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const doc = WorkoutDoc.parse(out.doc);
    expect(doc.name).toBe('Monday Upper');
    // The workout's own notes are about that day (and that client): they don't go to the Library.
    expect(doc.notes).toBeNull();
    const e = doc.blocks[0]!.exercises[0]!;
    expect(e.exerciseName).toBe('Bench Press');
    expect(e.note).toBe('Pause at the chest');
    expect(e.tempo).toBe('3-1-1-0');
    expect(e.substitutes).toEqual([]);
    expect(e.sets.map((s) => [s.setType, s.targetRepsMin, s.targetRepsMax, s.targetWeightKg, s.restSeconds])).toEqual([
      ['warmup', 12, 12, 20, 120],
      ['normal', 9, 9, 60, 120],
    ]);
    // New ids: the Library workout is its own thing.
    expect(doc.id).not.toBe(l.id);
    expect(e.id).not.toBe(l.blocks[0]!.exercises[0]!.id);
  });

  it('keeps swapped and added exercises as they were done, and leaves out exercises with nothing done', () => {
    const l = log([
      { id: uuid(), kind: 'straight', exercises: [ex('Seated Cable Row', [set()], { swappedFromExerciseId: uuid() })] },
      { id: uuid(), kind: 'straight', exercises: [ex('Skipped Curl', [set({ completedAt: null })])] },
      {
        id: uuid(),
        kind: 'straight',
        exercises: [ex('Weighted Bench Dip', [set({ target: target({ repsMin: null, repsMax: null, weightKg: null, restSeconds: null }) })], { plannedWorkoutExerciseId: null })],
      },
    ]);
    const out = loggedWorkoutDoc(l, uuid);
    if (!out.ok) throw new Error('expected ok');
    const doc = WorkoutDoc.parse(out.doc);
    expect(doc.blocks.map((b) => b.exercises[0]!.exerciseName)).toEqual(['Seated Cable Row', 'Weighted Bench Dip']);
    // An added exercise has no planned rest: it gets the builder's usual rest.
    expect(doc.blocks[1]!.exercises[0]!.sets[0]!.restSeconds).toBe(90);
  });

  it('a pick-one group becomes the option chosen; a superset with one exercise left done becomes a straight block', () => {
    const picked = ex('Pull Up', [set({ actualWeightKg: null })]);
    const l = log([
      { id: uuid(), kind: 'choice', pickedExerciseId: picked.id, exercises: [ex('Lat Pulldown', [set({ completedAt: null })]), picked] },
      { id: uuid(), kind: 'superset', exercises: [ex('Curl', [set()]), ex('Pushdown', [set({ completedAt: null })])] },
      { id: uuid(), kind: 'superset', exercises: [ex('Fly', [set()]), ex('Raise', [set()])] },
    ]);
    const out = loggedWorkoutDoc(l, uuid);
    if (!out.ok) throw new Error('expected ok');
    const doc = WorkoutDoc.parse(out.doc);
    expect(doc.blocks.map((b) => [b.kind, b.exercises.map((e) => e.exerciseName)])).toEqual([
      ['straight', ['Pull Up']],
      ['straight', ['Curl']],
      ['superset', ['Fly', 'Raise']],
    ]);
    // No weight done: none planned.
    expect(doc.blocks[0]!.exercises[0]!.sets[0]!.targetWeightKg).toBeNull();
  });

  it('keeps sections that still hold exercises, in order, and drops ones left empty', () => {
    const warm = { id: uuid(), name: 'Warm-Up' };
    const main = { id: uuid(), name: 'Main' };
    const core = { id: uuid(), name: 'Core' };
    const l = log(
      [
        { id: uuid(), sectionId: warm.id, kind: 'straight', exercises: [ex('Bike', [set({ completedAt: null })])] },
        { id: uuid(), sectionId: main.id, kind: 'straight', exercises: [ex('Squat', [set()])] },
        { id: uuid(), sectionId: core.id, kind: 'straight', exercises: [ex('Plank', [set()])] },
      ],
      [warm, main, core],
    );
    const out = loggedWorkoutDoc(l, uuid);
    if (!out.ok) throw new Error('expected ok');
    const doc = WorkoutDoc.parse(out.doc);
    expect(doc.sections.map((s) => s.name)).toEqual(['Main', 'Core']);
    expect(doc.blocks.map((b) => doc.sections.find((s) => s.id === b.sectionId)?.name)).toEqual(['Main', 'Core']);
  });

  it('a drop set left first (its set before it not done) becomes a normal set; a warm-up is never "to failure"', () => {
    const l = log([
      {
        id: uuid(),
        kind: 'straight',
        exercises: [
          ex('Row', [
            set({ completedAt: null }),
            set({ setType: 'drop', target: target({ toFailure: true }) }),
            set({ setType: 'warmup', target: target({ toFailure: true }) }),
          ]),
        ],
      },
    ]);
    const out = loggedWorkoutDoc(l, uuid);
    if (!out.ok) throw new Error('expected ok');
    const sets = WorkoutDoc.parse(out.doc).blocks[0]!.exercises[0]!.sets;
    expect(sets.map((s) => [s.setType, s.toFailure])).toEqual([
      ['normal', true],
      ['warmup', false],
    ]);
  });

  it('keeps only what the exercise measures (a timed plank: the time, never reps)', () => {
    const l = log([
      {
        id: uuid(),
        kind: 'straight',
        exercises: [ex('Plank', [set({ actualReps: 3, actualWeightKg: null, actualDurationS: 45 })], { trackingType: 'time' })],
      },
    ]);
    const out = loggedWorkoutDoc(l, uuid);
    if (!out.ok) throw new Error('expected ok');
    const s = WorkoutDoc.parse(out.doc).blocks[0]!.exercises[0]!.sets[0]!;
    expect([s.targetRepsMin, s.targetDurationS]).toEqual([null, 45]);
  });

  it('refuses a log with nothing done', () => {
    const l = log([{ id: uuid(), kind: 'straight', exercises: [ex('Squat', [set({ completedAt: null })])] }], [], 'in_progress');
    expect(loggedWorkoutDoc(l, uuid)).toEqual({ ok: false, code: 'log_nothing_done' });
  });
});
