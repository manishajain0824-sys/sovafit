import { BuildWorkoutArgs, draftFromArgs, exerciseLibrary, noMarks, type ExerciseIndexRow } from '@caltracker/shared';
import type { SovaReads } from '../tools';
import type { SovaDraft, WorkoutReads } from '../workout';

// Made-up clients and exercises for the workout skill's tests and its scored set. No real person or data.

export const TODAY = '2027-01-05'; // a Tuesday
export const ALEX = { id: '1a000000-0000-4000-8000-000000000001', name: 'Alex Rivera' };
export const JORDAN = { id: '1b000000-0000-4000-8000-000000000002', name: 'Jordan Park' };
export const SAM = { id: '1c000000-0000-4000-8000-000000000003', name: 'Sam Lee' };
export const JORDAN_E = { id: '1d000000-0000-4000-8000-000000000004', name: 'Jordan Ellis' };
/** Switched Sova off. */
export const MAYA = { id: '1e000000-0000-4000-8000-000000000005', name: 'Maya Torres' };

const ex = (n: number, name: string, equipment: string | null, trackingType: ExerciseIndexRow['trackingType'], extra: Partial<ExerciseIndexRow> = {}): ExerciseIndexRow => ({
  id: `0e000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`,
  name,
  equipment,
  trackingType,
  primaryMuscles: [],
  secondaryMuscles: [],
  category: null,
  source: 'builtin',
  imagePath: null,
  ...extra,
});
export const EXERCISES = [
  ex(1, 'Bike, easy', 'Bike', 'time'),
  ex(2, 'Glute bridge', null, 'reps'),
  ex(3, 'Romanian deadlift', 'Barbell', 'weight_reps'),
  ex(4, 'Reverse lunge', 'Dumbbell', 'weight_reps', { perSide: 'leg' }),
  ex(5, 'Step-up', 'Dumbbell', 'weight_reps', { perSide: 'leg' }),
  ex(6, 'Leg press', 'Machine', 'weight_reps'),
  ex(7, 'Plank', null, 'time'),
  ex(8, 'Goblet squat', 'Dumbbell', 'weight_reps'),
  ex(9, 'Dumbbell row', 'Dumbbell', 'weight_reps', { perSide: 'side' }),
  ex(10, 'Push-up', null, 'reps'),
  ex(11, 'Dumbbell shoulder press', 'Dumbbell', 'weight_reps'),
  ex(12, 'Calf raise', null, 'reps'),
];
export const library = exerciseLibrary(EXERCISES);

export const fakeReads = (clients = [ALEX, JORDAN, SAM], more: Partial<SovaReads> = {}): SovaReads => ({
  clients: () => Promise.resolve(clients),
  off: () => Promise.resolve([MAYA]),
  needs: () => Promise.resolve([]),
  waiting: () => Promise.resolve([]),
  week: () => Promise.resolve({ planned: 0, done: 0, missed: 0, workouts: [] }),
  messages: () => Promise.resolve([]),
  ...more,
});
export const fakeWorkoutReads = (more: Partial<WorkoutReads> = {}): WorkoutReads => ({
  library: () => Promise.resolve(library),
  lastTrained: () => Promise.resolve(new Map([[JORDAN.id, 1], [JORDAN_E.id, 12]])),
  planned: () => Promise.resolve([]),
  ...more,
});

export function countedIds(block = '4000'): () => string {
  let n = 0;
  return () => `00000000-0000-${block}-8000-${String(++n).padStart(12, '0')}`;
}

export const LOWER_ROWS = [
  { section: 'Warm-up', exercise: 'Bike, easy', sets: 1, seconds: 300 },
  { section: 'Warm-up', exercise: 'Glute bridge', sets: 2, reps: '12' },
  { section: 'Strength', exercise: 'Romanian deadlift', sets: 3, reps: '8', weight: '40 kg', rest_s: 90 },
  { section: 'Strength', exercise: 'Reverse lunge', sets: 3, reps: '10', weight: '8 kg', rest_s: 60 },
  { section: 'Strength', exercise: 'Leg press', sets: 3, reps: '10', weight: '60 kg', rest_s: 60 },
  { section: 'Strength', exercise: 'Plank', sets: 3, seconds: 30 },
];

/** A first draft for Jordan Park, as Sova would have left it. */
export function lowerDraft(more: Partial<SovaDraft> = {}): SovaDraft {
  const args = BuildWorkoutArgs.parse({ name: 'Lower body, knee friendly', client_ids: [JORDAN.id], exercises: LOWER_ROWS, notes: 'Easy on the left knee today.' });
  const made = draftFromArgs(args, library, 'kg', countedIds());
  if (!made.ok) throw new Error(made.problems.join('\n'));
  return { doc: made.doc, base: made.doc, marks: noMarks(), revised: false, clients: [JORDAN], tainted: false, ids: {}, ...more };
}
