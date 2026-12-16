import { describe, expect, it } from 'vitest';
import {
  baseWorkoutName,
  isProgramCopy,
  parseLoadKg,
  parseReps,
  plannerColumn,
  programCopyName,
  repeatedExerciseIds,
  setSetsAndReps,
  setsAndRepsError,
  setsAndRepsOf,
  programWeekDays,
} from '../../src/workouts/planner';
import { WorkoutDoc } from '../../src/workouts/schema';
import type { WorkoutBlockDoc, WorkoutExerciseDoc, WorkoutSetDoc } from '../../src/workouts/schema';

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const LB = 0.45359237;
const units = { weight: 'lb' as const, distance: 'mi' as const };
const set = (over: Partial<WorkoutSetDoc> = {}): WorkoutSetDoc => ({
  id: id(),
  setType: 'normal',
  targetRepsMin: 6,
  targetRepsMax: 6,
  targetWeightKg: null,
  targetDurationS: null,
  targetDistanceM: null,
  toFailure: false,
  restSeconds: 90,
  note: null,
  ...over,
});
const exercise = (
  name: string,
  sets: WorkoutSetDoc[],
  exerciseId = id(),
  trackingType: WorkoutExerciseDoc['trackingType'] = 'weight_reps',
): WorkoutExerciseDoc => ({ id: id(), exerciseId, exerciseName: name, trackingType, note: null, sets, substitutes: [] });
const block = (kind: WorkoutBlockDoc['kind'], exercises: WorkoutExerciseDoc[], sectionId: string | null = null): WorkoutBlockDoc => ({
  id: id(),
  sectionId,
  kind,
  exercises,
});
const doc = (blocks: WorkoutBlockDoc[], sections: { id: string; name: string }[] = []): WorkoutDoc => ({
  id: id(),
  name: 'Upper A',
  notes: null,
  sections,
  blocks,
});

const BAND = id();
const KNEE = id();

describe('plannerColumn', () => {
  it('lists every exercise under its section with sets × reps and load', () => {
    const warm = { id: id(), name: 'Warm-up' };
    const main = { id: id(), name: 'Main' };
    const d = doc(
      [
        block('straight', [exercise('Band Pull-Apart', [set({ targetRepsMin: 15, targetRepsMax: 15 }), set({ targetRepsMin: 15, targetRepsMax: 15 })], BAND)], warm.id),
        block('straight', [exercise('Bench Press', [1, 2, 3, 4].map(() => set({ targetWeightKg: 185 * LB })))], main.id),
        block('straight', [exercise('Incline DB Press', [1, 2, 3].map(() => set({ targetRepsMin: 8, targetRepsMax: 10 })))], main.id),
      ],
      [warm, main],
    );
    const col = plannerColumn(d, units);
    expect(col.sections.map((s) => s.name)).toEqual(['Warm-up', 'Main']);
    expect(col.sections[1]!.rows.map((r) => [r.name, r.prescription, r.load])).toEqual([
      ['Bench Press', '4 × 6', '185 lb'],
      ['Incline DB Press', '3 × 8–10', null],
    ]);
    expect(col.sections[0]!.rows[0]!.prescription).toBe('2 × 15');
    expect(col.exercises).toBe(3);
    expect(col.sets).toBe('9');
  });

  it('reads cardio as its summary line and marks it as not reps-editable', () => {
    const bike = exercise('Bike steady', [set({ targetRepsMin: null, targetRepsMax: null, targetDurationS: 2700 })], id(), 'time');
    const row = plannerColumn(doc([block('straight', [bike])]), units).sections[0]!.rows[0]!;
    expect(row.repsEditable).toBe(false);
    expect(row.prescription).toContain('45:00');
  });

  it('tags superset and pick-one rows', () => {
    const d = doc([block('superset', [exercise('A', [set()]), exercise('B', [set()])]), block('choice', [exercise('C', [set()]), exercise('D', [set()])])]);
    const rows = plannerColumn(d, units).sections[0]!.rows;
    expect(rows.map((r) => r.group)).toEqual(['superset', 'superset', 'choice', 'choice']);
    expect(plannerColumn(d, units).exercises).toBe(3);
  });
});

describe('repeatedExerciseIds', () => {
  it('marks exercises in more than one workout, counting each workout once', () => {
    const push = doc([block('straight', [exercise('Band Pull-Apart', [set()], BAND)]), block('straight', [exercise('Band Pull-Apart', [set()], BAND)])]);
    const pull = doc([block('straight', [exercise('Band Pull-Apart', [set()], BAND)]), block('straight', [exercise('Hanging Knee Raise', [set()], KNEE)])]);
    const lower = doc([block('straight', [exercise('Hanging Knee Raise', [set()], KNEE)])]);
    expect(repeatedExerciseIds([push, pull, lower])).toEqual(new Set([BAND, KNEE]));
    expect(repeatedExerciseIds([push])).toEqual(new Set());
  });
});

describe('parseReps / setsAndRepsError', () => {
  it('reads a number or a range', () => {
    expect(parseReps('8')).toEqual({ min: 8, max: 8 });
    expect(parseReps(' 8 - 10 ')).toEqual({ min: 8, max: 10 });
    expect(parseReps('8–10')).toEqual({ min: 8, max: 10 });
    expect(parseReps('10-8')).toBeNull();
    expect(parseReps('0')).toBeNull();
    expect(parseReps('abc')).toBeNull();
    expect(parseReps('8-10-12')).toBeNull();
    expect(parseReps('-')).toBeNull();
  });
  it('stays fast on a long run of spaces (no regex backtracking)', () => {
    const spaces = ' '.repeat(100_000);
    const t0 = performance.now();
    expect(parseReps(`8${spaces}x`)).toBeNull();
    expect(parseReps(`8${spaces}-${spaces}10`)).toEqual({ min: 8, max: 10 });
    expect(parseReps(`1${spaces}1${spaces}`)).toBeNull();
    expect(performance.now() - t0).toBeLessThan(200);
  });
  it('checks sets 1-20 and the reps', () => {
    expect(setsAndRepsError(4, '6')).toBeNull();
    expect(setsAndRepsError(0, '6')).toMatch(/Sets/);
    expect(setsAndRepsError(21, '6')).toMatch(/Sets/);
    expect(setsAndRepsError(3, '')).toMatch(/Reps/);
  });
});

describe('setSetsAndReps', () => {
  it('adds sets as copies of the last and sets the reps on working sets, keeping warm-ups', () => {
    const warm = set({ setType: 'warmup', targetRepsMin: 12, targetRepsMax: 12 });
    const ex = exercise('Bench Press', [warm, set({ targetWeightKg: 80 }), set({ targetWeightKg: 80 })]);
    const b = block('straight', [ex]);
    const out = setSetsAndReps(doc([b]), b.id, ex.id, { sets: 5, reps: '8' }, id);
    const sets = out.blocks[0]!.exercises[0]!.sets;
    expect(sets).toHaveLength(5);
    expect(sets[0]).toEqual(warm);
    expect(sets.slice(1).every((s) => s.targetRepsMin === 8 && s.targetRepsMax === 8 && s.targetWeightKg === 80)).toBe(true);
    expect(new Set(sets.map((s) => s.id)).size).toBe(5);
    expect(WorkoutDoc.safeParse(out).success).toBe(true);
    expect(setsAndRepsOf(out.blocks[0]!.exercises[0]!, 'kg')).toEqual({ sets: 5, reps: '8', load: '80', hasLoad: true });
  });

  it('sets the load in the coach’s unit on working sets, and an empty box clears it', () => {
    const ex = exercise('Bench Press', [set({ setType: 'warmup', targetWeightKg: 40 }), set({ targetWeightKg: 80 })]);
    const b = block('straight', [ex]);
    const out = setSetsAndReps(doc([b]), b.id, ex.id, { sets: 3, reps: '6', load: '185' }, id, 'lb');
    const sets = out.blocks[0]!.exercises[0]!.sets;
    expect(sets[0]!.targetWeightKg).toBe(40);
    expect(sets.slice(1).every((s) => s.targetWeightKg === 83.915)).toBe(true);
    expect(setsAndRepsOf(out.blocks[0]!.exercises[0]!, 'lb').load).toBe('185');
    const cleared = setSetsAndReps(out, b.id, ex.id, { sets: 3, reps: '6', load: '' }, id, 'lb');
    expect(cleared.blocks[0]!.exercises[0]!.sets.slice(1).every((s) => s.targetWeightKg === null)).toBe(true);
    expect(setSetsAndReps(out, b.id, ex.id, { sets: 3, reps: '6', load: 'heavy' }, id, 'lb')).toBe(out);
  });

  it('reads and parses loads', () => {
    expect(parseLoadKg('', 'kg')).toBeNull();
    expect(parseLoadKg('62,5', 'kg')).toBe(62.5);
    expect(parseLoadKg('x', 'kg')).toBeUndefined();
    expect(parseLoadKg('5000', 'kg')).toBeUndefined();
    expect(setsAndRepsError(3, '8', { text: 'x', units: 'kg' })).toMatch(/Load/);
    const pushups = exercise('Pushups', [set()], id(), 'reps');
    expect(setsAndRepsOf(pushups, 'kg')).toEqual({ sets: 1, reps: '6', load: '', hasLoad: false });
  });

  it('removes sets from the end, with their drops', () => {
    const ex = exercise('Curl', [set(), set(), set(), set({ setType: 'drop', restSeconds: 0 })]);
    const b = block('straight', [ex]);
    const out = setSetsAndReps(doc([b]), b.id, ex.id, { sets: 2, reps: '10-12' }, id);
    const sets = out.blocks[0]!.exercises[0]!.sets;
    expect(sets.map((s) => s.setType)).toEqual(['normal', 'normal']);
    expect(sets.every((s) => s.targetRepsMin === 10 && s.targetRepsMax === 12)).toBe(true);
  });

  it('keeps a superset’s rounds matched and gives only the edited exercise the reps', () => {
    const a = exercise('A', [set(), set(), set()]);
    const bx = exercise('B', [set({ targetRepsMin: 15, targetRepsMax: 15 }), set({ targetRepsMin: 15, targetRepsMax: 15 }), set({ targetRepsMin: 15, targetRepsMax: 15 })]);
    const b = block('superset', [a, bx]);
    const grown = setSetsAndReps(doc([b]), b.id, a.id, { sets: 4, reps: '5' }, id);
    expect(grown.blocks[0]!.exercises.map((e) => e.sets.length)).toEqual([4, 4]);
    expect(grown.blocks[0]!.exercises[0]!.sets.every((s) => s.targetRepsMin === 5)).toBe(true);
    expect(grown.blocks[0]!.exercises[1]!.sets.every((s) => s.targetRepsMin === 15)).toBe(true);
    const shrunk = setSetsAndReps(grown, b.id, a.id, { sets: 2, reps: '5' }, id);
    expect(shrunk.blocks[0]!.exercises.map((e) => e.sets.length)).toEqual([2, 2]);
  });

  it('refuses bad input and exercises without reps', () => {
    const ex = exercise('Bench', [set()]);
    const b = block('straight', [ex]);
    const d = doc([b]);
    expect(setSetsAndReps(d, b.id, ex.id, { sets: 0, reps: '5' }, id)).toBe(d);
    expect(setSetsAndReps(d, b.id, ex.id, { sets: 3, reps: 'x' }, id)).toBe(d);
    const bike = exercise('Bike', [set({ targetRepsMin: null, targetRepsMax: null, targetDurationS: 60 })], id(), 'time');
    const cb = block('straight', [bike]);
    const cd = doc([cb]);
    expect(setSetsAndReps(cd, cb.id, bike.id, { sets: 3, reps: '5' }, id)).toBe(cd);
  });
});

describe('program copies', () => {
  it('names the copy after the program and recognises it', () => {
    expect(programCopyName('Upper A', 'Strength block')).toBe('Upper A (Strength block)');
    expect(isProgramCopy('Upper A (Strength block)', 'Strength block')).toBe(true);
    expect(isProgramCopy('Upper A', 'Strength block')).toBe(false);
    expect(programCopyName('x'.repeat(100), 'P').length).toBeLessThanOrEqual(100);
  });

  it('never stacks suffixes, and numbers a copy when the plain name is taken', () => {
    expect(programCopyName('Upper A (Strength block)', 'Strength block')).toBe('Upper A (Strength block)');
    expect(programCopyName('Upper A (Strength block 2)', 'Strength block')).toBe('Upper A (Strength block)');
    expect(programCopyName('Upper A', 'Strength block', 2)).toBe('Upper A (Strength block 2)');
    expect(isProgramCopy('Upper A (Strength block 2)', 'Strength block')).toBe(true);
    expect(baseWorkoutName('Upper A (Strength block) (Strength block)', 'Strength block')).toBe('Upper A');
    // Another program's suffix is part of the name.
    expect(baseWorkoutName('Upper A (Other)', 'Strength block')).toBe('Upper A (Other)');
    // Regex characters in a program name are plain text.
    expect(programCopyName('Upper A (Hypertrophy + Conditioning)', 'Hypertrophy + Conditioning')).toBe('Upper A (Hypertrophy + Conditioning)');
  });
});

describe('programWeekDays', () => {
  it('groups one week’s slots into seven days in order', () => {
    const slots = [
      { week: 2, day: 3, position: 1, id: 'b' },
      { week: 2, day: 3, position: 0, id: 'a' },
      { week: 1, day: 1, position: 0, id: 'x' },
      { week: 2, day: 7, position: 0, id: 'c' },
    ];
    const days = programWeekDays(slots, 2);
    expect(days).toHaveLength(7);
    expect(days[2]!.map((s) => s.id)).toEqual(['a', 'b']);
    expect(days[6]!.map((s) => s.id)).toEqual(['c']);
    expect(days[0]).toEqual([]);
  });
});
