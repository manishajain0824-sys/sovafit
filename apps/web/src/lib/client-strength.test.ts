import { describe, expect, it } from 'vitest';
import type { WorkoutLogDoc } from '@caltracker/shared';
import { EXERCISE_LOG_PAGE, buildStrength, readAllPages } from './client-strength';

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
