import { describe, expect, it, vi } from 'vitest';
import { loadAmrapScores } from './amrap-scores';

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n: number, rounds: number) => ({
  id: u(n), workout_id: null, any_time_workout_id: null, name: 'Cindy', status: 'completed', started_at: `2026-12-${n}T10:00:00.000Z`, finished_at: `2026-12-${n}T10:21:00.000Z`,
  last_activity_at: `2026-12-${n}T10:21:00.000Z`, auto_finished: false, revision: 1, notes: null, sections: [],
  log_blocks: [{
    id: u(n + 100), position: 0, kind: 'straight', section_id: null, section_name: null, picked_exercise_id: null, amrap_seconds: 1200, amrap_name: 'Cindy', amrap_rounds: rounds, amrap_state: null,
    log_exercises: [{ id: u(n + 200), position: 0, exercise_id: u(4), tracking_type: 'reps', planned_workout_exercise_id: null, swapped_from_exercise_id: null, note: null, substitute_options: [], exercises: { name: 'Pull-up' },
      log_sets: [{ id: u(n + 300), position: 0, set_type: 'normal', target_reps_min: 5, target_reps_max: 5, target_weight_kg: null, target_duration_s: null, target_distance_m: null, target_incline_pct: null, target_level: null, target_to_failure: false, rest_seconds: 0, target_note: null, actual_reps: rounds * 5, actual_weight_kg: null, actual_duration_s: null, actual_distance_m: null, completed_at: `2026-12-${n}T10:05:00.000Z` }] }],
  }],
});

describe('loadAmrapScores', () => {
  it("reads one client's finished AMRAP logs in this workspace, newest first", async () => {
    const calls: unknown[][] = [];
    const query: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'not', 'order', 'limit']) query[m] = (...a: unknown[]) => (calls.push([m, ...a]), query);
    query.then = (ok: (v: unknown) => unknown) => ok({ data: [row(28, 14), row(14, 13)], error: null });
    const from = vi.fn(() => query);
    const scores = await loadAmrapScores({ from } as never, u(1), u(2));
    expect(from).toHaveBeenCalledWith('workout_logs');
    expect(calls).toContainEqual(['eq', 'workspace_id', u(1)]);
    expect(calls).toContainEqual(['eq', 'client_id', u(2)]);
    expect(calls).toContainEqual(['eq', 'status', 'completed']);
    expect(calls).toContainEqual(['not', 'only.amrap_seconds', 'is', null]);
    expect(scores.map((s) => [s.rounds, s.ownReps, s.workoutName])).toEqual([[14, false, 'Cindy'], [13, false, 'Cindy']]);
  });
});
