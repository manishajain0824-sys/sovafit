// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WorkoutLogDoc } from '@caltracker/shared';
import { PlannedVsActual } from './planned-vs-actual';

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const target = { repsMin: 5, repsMax: 5, weightKg: null, durationS: null, distanceM: null, inclinePct: null, level: null, toFailure: false, restSeconds: 0, note: null };
const log = (reps: number[]) =>
  WorkoutLogDoc.parse({
    id: u(1), workoutId: null, name: 'Cindy', status: 'completed', startedAt: '2026-12-28T10:00:00.000Z', finishedAt: '2026-12-28T10:21:00.000Z',
    lastActivityAt: '2026-12-28T10:21:00.000Z', autoFinished: false, revision: 1, notes: null, sections: [],
    blocks: [{
      id: u(2), sectionId: null, kind: 'straight', pickedExerciseId: null,
      amrap: { seconds: 1200, name: 'Cindy', rounds: 2, state: { startedAt: 1, runAt: null, bankedMs: 1200000, laps: [{ ms: 84000, reps }, { ms: 134000, reps }], roundReps: null, endedAt: 2, savedAt: 2 } },
      exercises: [{ id: u(3), exerciseId: u(4), exerciseName: 'Pull-up', trackingType: 'reps', plannedWorkoutExerciseId: null, swappedFromExerciseId: null, note: null, substituteOptions: [],
        sets: [{ id: u(5), setType: 'normal', target, actualReps: reps[0]! * 2, actualWeightKg: null, actualDurationS: null, actualDistanceM: null, completedAt: '2026-12-28T10:02:00.000Z' }] }],
    }],
  });

let root: Root;
let el: HTMLDivElement;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  el = document.createElement('div');
  root = createRoot(el);
});
afterEach(() => act(() => root.unmount()));
const show = (reps: number[], edit = false) =>
  act(() => root.render(<PlannedVsActual log={log(reps)} units={{ weight: 'lb', distance: 'mi' } as never} swappedFrom={{}} edit={edit ? { drafts: {}, onChange: () => {} } : undefined} />));

describe('an AMRAP in a logged workout', () => {
  it('shows rounds, the stored total and round times, with no set table', () => {
    show([5]);
    expect(el.textContent).toContain('AMRAP · 20 min · Cindy');
    expect(el.textContent).toContain('2 rounds');
    expect(el.textContent).toContain('10 reps');
    expect(el.textContent).toContain('1:24');
    expect(el.textContent).not.toContain('own reps');
    expect(el.querySelector('th')?.textContent).toBe('Exercise');
  });

  it('shows "own reps" beside the score and the stored total, not rounds x target; read-only while correcting', () => {
    show([3], true);
    expect(el.textContent).toContain('2 rounds · own reps');
    expect(el.textContent).toContain('6 reps');
    expect(el.querySelector('input')).toBeNull();
  });
});
