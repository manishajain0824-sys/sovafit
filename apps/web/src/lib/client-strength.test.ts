import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, LogTreeRow, WorkoutLogDoc } from '@caltracker/shared';
import { EXERCISE_LOG_PAGE, buildStrength, loadClientStrengthIn, readAllPages } from './client-strength';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const SQUAT = id(9);
const log = (finishedAt: string): WorkoutLogDoc => ({
  id: id(1), workoutId: null, name: 'Legs', status: 'completed', startedAt: finishedAt, finishedAt, lastActivityAt: finishedAt,
  autoFinished: false, revision: 0, notes: null, sections: [],
  blocks: [{ id: id(2), sectionId: null, pickedExerciseId: null, kind: 'straight', exercises: [{
    id: id(3), exerciseId: SQUAT, exerciseName: 'Squat', trackingType: 'weight_reps', plannedWorkoutExerciseId: null, swappedFromExerciseId: null, note: null, substituteId: null, substituteOptions: [],
    sets: [{ id: id(4), setType: 'normal', target: { repsMin: null, repsMax: null, weightKg: null, durationS: null, distanceM: null, toFailure: false, restSeconds: null }, actualReps: 5, actualWeightKg: 100, actualDurationS: null, actualDistanceM: null, completedAt: finishedAt }],
  }] }],
});

describe('buildStrength', () => {
  it('puts a 23:30 local workout on the client\'s own day, not the UTC one', () => {
    // 23:30 on 20 Oct in New York (UTC-4) is 03:30 UTC on 21 Oct.
    const logs = [log('2026-10-21T03:30:00.000Z')];
    expect(buildStrength(logs, 'America/New_York')[0]?.points[0]?.date).toBe('2026-10-20');
    expect(buildStrength(logs, 'UTC')[0]?.points[0]?.date).toBe('2026-10-21');
  });
});

describe('readAllPages: one exercise page reads every session, not the newest few', () => {
  const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `row-${from + i}` }));
  const source = (total: number) => {
    const calls: number[] = [];
    const all = rows(total);
    return { calls, page: (from: number, size: number) => { calls.push(from); return Promise.resolve(all.slice(from, from + size)); } };
  };

  it('keeps asking for the next page until one comes back short', async () => {
    const s = source(EXERCISE_LOG_PAGE * 2 + 20);
    const got = await readAllPages(s.page);
    expect(got).toHaveLength(EXERCISE_LOG_PAGE * 2 + 20);
    expect(s.calls).toEqual([0, EXERCISE_LOG_PAGE, EXERCISE_LOG_PAGE * 2]);
    expect(got.at(-1)!.id).toBe(`row-${EXERCISE_LOG_PAGE * 2 + 19}`);
  });

  it('a short first page is one read; a full last page needs one more (empty) read', async () => {
    const few = source(4);
    expect(await readAllPages(few.page)).toHaveLength(4);
    expect(few.calls).toEqual([0]);
    const exact = source(EXERCISE_LOG_PAGE);
    expect(await readAllPages(exact.page)).toHaveLength(EXERCISE_LOG_PAGE);
    expect(exact.calls).toEqual([0, EXERCISE_LOG_PAGE]);
  });

  it('a workout that moves between two pages while reading is kept once', async () => {
    const pages = [[...rows(EXERCISE_LOG_PAGE)], [{ id: 'row-0' }, { id: 'row-new' }]];
    const got = await readAllPages((from) => Promise.resolve(pages[from / EXERCISE_LOG_PAGE] ?? []));
    expect(got).toHaveLength(EXERCISE_LOG_PAGE + 1);
  });

  it('never stops quietly: past its limit it fails loudly instead of showing a part', async () => {
    await expect(readAllPages((from, size) => Promise.resolve(rows(size, from)))).rejects.toThrow(/too many/i);
  });
});

describe('loadClientStrengthIn: the Training tab and the Metrics list read every finished workout', () => {
  const DEADLIFT = id(8);
  // Newest first, as the read orders them: workout n was finished n days before 1 Dec 2026.
  const row = (n: number, exerciseId: string, name: string, weightKg: number): LogTreeRow => {
    const at = new Date(Date.UTC(2026, 11, 1) - n * 86_400_000).toISOString();
    return {
      id: `log-${n}`, workout_id: null, name: 'Legs', status: 'completed', started_at: at, finished_at: at, last_activity_at: at,
      auto_finished: false, revision: 0, notes: null,
      log_blocks: [{ id: `b-${n}`, position: 0, kind: 'straight', section_id: null, section_name: null, picked_exercise_id: null, log_exercises: [{
        id: `e-${n}`, position: 0, exercise_id: exerciseId, planned_workout_exercise_id: null, swapped_from_exercise_id: null, note: null,
        exercises: { name, tracking_type: 'weight_reps' },
        log_sets: [{ id: `s-${n}`, position: 0, set_type: 'normal', target_reps_min: null, target_reps_max: null, target_weight_kg: null, target_duration_s: null,
          target_distance_m: null, to_failure: false, rest_seconds: null, actual_reps: 5, actual_weight_kg: weightKg, actual_duration_s: null, actual_distance_m: null, completed_at: at }],
      }] }],
    };
  };
  const fake = (all: LogTreeRow[]) => {
    const ranges: Array<[number, number]> = [];
    const db = {
      from: (table: string) => ({
        select: () => {
          let range: [number, number] | null = null;
          let limit: number | null = null;
          const rows = () => (table !== 'workout_logs' ? null : range ? all.slice(range[0], range[1] + 1) : all.slice(0, limit ?? 1000));
          const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => ok({ data: rows(), error: null }) };
          for (const m of ['eq', 'order']) q[m] = () => q;
          q.range = (from: number, to: number) => (ranges.push([from, to]), (range = [from, to]), q);
          q.limit = (n: number) => ((limit = n), q);
          q.maybeSingle = () => Promise.resolve({ data: { time_zone: 'UTC' }, error: null });
          return q;
        },
      }),
    } as unknown as SupabaseClient<Database>;
    return { db, ranges };
  };

  it('a lift last done more than 300 workouts ago is still there, and the first session is the real first', async () => {
    // 700 workouts: squats in the newest 699 (the oldest of them the lightest), one deadlift before all of them.
    const all = [...Array.from({ length: 699 }, (_, n) => row(n, SQUAT, 'Squat', 100 + (698 - n) * 0.1)), row(699, DEADLIFT, 'Deadlift', 180)];
    const { db, ranges } = fake(all);
    const { exercises, timeZone } = await loadClientStrengthIn(db, 'w', 'c');
    expect(timeZone).toBe('UTC');
    expect(ranges).toEqual([[0, EXERCISE_LOG_PAGE - 1], [EXERCISE_LOG_PAGE, 2 * EXERCISE_LOG_PAGE - 1], [2 * EXERCISE_LOG_PAGE, 3 * EXERCISE_LOG_PAGE - 1]]);
    expect(exercises.map((e) => e.name).sort()).toEqual(['Deadlift', 'Squat']);
    const squat = exercises.find((e) => e.exerciseId === SQUAT)!;
    expect(squat.points).toHaveLength(699);
    // The oldest squat (workout 698, 100 kg), not the oldest of the newest 300.
    expect(squat.points.map((p) => p.date).sort()[0]).toBe(new Date(Date.UTC(2026, 11, 1) - 698 * 86_400_000).toISOString().slice(0, 10));
  });

  it('a client with few workouts is still one read', async () => {
    const { db, ranges } = fake([row(0, SQUAT, 'Squat', 100), row(1, SQUAT, 'Squat', 95)]);
    const { exercises } = await loadClientStrengthIn(db, 'w', 'c');
    expect(exercises[0]!.points).toHaveLength(2);
    expect(ranges).toEqual([[0, EXERCISE_LOG_PAGE - 1]]);
  });
});
