import { startLogFromWorkout } from '../../src/logs/start';
import type { AmrapState, WorkoutLogDoc } from '../../src/logs/schema';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

export const T0 = Date.parse('2026-12-28T10:00:00.000Z');
export const iso = (ms: number) => new Date(ms).toISOString();

/** Library exercise ids: the same in every workout built here, so keys can match. */
export const LIB = [
  '00000000-0000-4000-8000-a00000000001',
  '00000000-0000-4000-8000-a00000000002',
  '00000000-0000-4000-8000-a00000000003',
  '00000000-0000-4000-8000-a00000000004',
];
const NAMES = ['Pull-up', 'Push-up', 'Air squat', 'Burpee', 'Sit-up', 'Lunge', 'Box jump', 'Jumping jack'];

export type AmrapOpts = { seconds?: number; reps?: number[]; lib?: string[]; name?: string | null; withStraight?: boolean };

const set = (reps: number) => ({
  id: uuid(),
  setType: 'normal',
  targetRepsMin: reps,
  targetRepsMax: reps,
  targetWeightKg: null,
  targetDurationS: null,
  targetDistanceM: null,
  toFailure: false,
  restSeconds: 0,
  note: null,
});

/** "Cindy": 20 min of 5 pull-ups, 10 push-ups, 15 air squats (options change it). `withStraight` adds a normal bench block first. */
export function amrapWorkout({ seconds = 1200, reps = [5, 10, 15], lib = LIB, name = 'Cindy', withStraight = false }: AmrapOpts = {}): WorkoutDoc {
  const amrapBlock = {
    id: uuid(),
    kind: reps.length > 1 ? 'superset' : 'straight',
    amrap: { seconds, name },
    exercises: reps.map((r, i) => ({ id: uuid(), exerciseId: lib[i]!, exerciseName: NAMES[i]!, trackingType: 'reps', note: null, sets: [set(r)] })),
  };
  const bench = {
    id: uuid(),
    kind: 'straight',
    exercises: [
      {
        id: uuid(),
        exerciseId: uuid(),
        exerciseName: 'Bench press',
        trackingType: 'weight_reps',
        note: null,
        sets: [{ ...set(8), targetWeightKg: 60 }],
      },
    ],
  };
  return WorkoutDoc.parse({ id: uuid(), name: 'Cindy day', notes: null, blocks: withStraight ? [bench, amrapBlock] : [amrapBlock] });
}

/** A log of amrapWorkout started at `startMs`, and its AMRAP block's id. */
export function amrapLog(opts: AmrapOpts = {}, startMs = T0): { log: WorkoutLogDoc; blockId: string } {
  const log = startLogFromWorkout(amrapWorkout(opts), uuid, iso(startMs));
  const block = log.blocks.find((b) => b.amrap)!;
  return { log, blockId: block.id };
}

export const amrapBlockOf = (log: WorkoutLogDoc) => log.blocks.find((b) => b.amrap)!;

/** The log with the AMRAP block's clock and rounds set directly (for states hard to reach by taps). */
export function withAmrapState(log: WorkoutLogDoc, state: AmrapState, rounds: number | null): WorkoutLogDoc {
  return {
    ...log,
    blocks: log.blocks.map((b) => (b.amrap ? { ...b, amrap: { ...b.amrap, state, rounds } } : b)),
  };
}
