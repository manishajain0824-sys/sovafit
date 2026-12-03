import { addLogExercise, fillFromPast, WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { parsePastSessions } from './past-sessions';

const T0 = '2026-12-02T10:00:00.000Z';
let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

describe('last time for cardio (incline and level)', () => {
  it('reads the done incline and level from a past session', () => {
    const [s] = parsePastSessions([
      {
        id: id(),
        name: 'Cardio',
        finished_at: '2026-11-29T11:00:00Z',
        notes: null,
        log_blocks: [
          {
            position: 0,
            log_exercises: [
              {
                position: 0,
                note: null,
                log_sets: [
                  {
                    position: 0,
                    set_type: 'normal',
                    actual_reps: null,
                    actual_weight_kg: null,
                    actual_duration_s: 1800,
                    actual_distance_m: '3000.00',
                    actual_incline_pct: '5.5',
                    actual_level: 8,
                    completed_at: '2026-11-29T10:00:00Z',
                  },
                ],
              },
            ],
          },
        ],
      },
    ]);
    expect(s.sets[0]).toEqual({
      setType: 'normal',
      actualReps: null,
      actualWeightKg: null,
      actualDurationS: 1800,
      actualDistanceM: 3000,
      actualInclinePct: 5.5,
      actualLevel: 8,
    });
  });

  it('"Use these numbers" fills incline on a treadmill', () => {
    const empty = WorkoutLogDoc.parse({
      id: id(),
      workoutId: null,
      name: 'Today',
      status: 'in_progress',
      startedAt: T0,
      finishedAt: null,
      lastActivityAt: T0,
      autoFinished: false,
      revision: 0,
      notes: null,
      blocks: [],
    });
    const log = addLogExercise(empty, { id: id(), name: 'Walking, Treadmill', trackingType: 'cardio_incline' }, id, T0);
    const ex = log.blocks[0].exercises[0];
    const { log: filled, filledSetIds } = fillFromPast(log, ex.id, [
      { setType: 'normal', actualReps: null, actualWeightKg: null, actualDurationS: 1800, actualDistanceM: 3000, actualInclinePct: 6 },
    ]);
    expect(filledSetIds).toHaveLength(1);
    expect(filled.blocks[0].exercises[0].sets[0]).toMatchObject({ actualDurationS: 1800, actualDistanceM: 3000, actualInclinePct: 6 });
  });
});
