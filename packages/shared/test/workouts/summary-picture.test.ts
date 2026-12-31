import type { LogBlockDoc, LogSetDoc, WorkoutLogDoc } from '@caltracker/shared';
import { summaryPictureLine } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';

const set = (position: number, done: boolean): LogSetDoc => ({
  id: `set-${position}`,
  position,
  target: null,
  repsMin: null,
  repsMax: null,
  repsPerSide: false,
  warmup: false,
  completedAt: done ? '2026-12-29T20:10:00.000Z' : null,
  actualWeightKg: done ? 20 : null,
  actualReps: done ? 8 : null,
  actualDurationS: null,
  actualDistanceM: null,
  drops: [],
}) as unknown as LogSetDoc;

const doc = (done: number, open: number, minutes: number): WorkoutLogDoc =>
  ({
    name: 'Leg day',
    startedAt: '2026-12-29T20:00:00.000Z',
    finishedAt: new Date(Date.parse('2026-12-29T20:00:00.000Z') + minutes * 60_000).toISOString(),
    blocks: [
      {
        id: 'b',
        position: 0,
        kind: 'single',
        exercises: [
          {
            id: 'e',
            position: 0,
            exerciseId: 'x',
            exerciseName: 'Leg Extension',
            planned: true,
            sets: [...Array.from({ length: done }, (_, i) => set(i, true)), ...Array.from({ length: open }, (_, i) => set(done + i, false))],
          },
        ],
      } as unknown as LogBlockDoc,
    ],
  }) as unknown as WorkoutLogDoc;

describe('the line under the name on the saved summary picture', () => {
  it('date, sets done and minutes, with no skipped count', () => {
    expect(summaryPictureLine(doc(18, 7, 50), 'America/New_York')).toBe('Tue, Dec 29 · 18 of 25 sets · 50 min');
  });
  it('says "set" for one', () => {
    expect(summaryPictureLine(doc(1, 0, 5), 'America/New_York')).toBe('Tue, Dec 29 · 1 of 1 set · 5 min');
  });
  it('dates the workout in the phone’s time zone', () => {
    expect(summaryPictureLine(doc(1, 0, 5), 'Asia/Kolkata').startsWith('Wed, Dec 30')).toBe(true);
  });
  it('has no set count when there are no sets to count (an AMRAP-only workout), as the screen', () => {
    expect(summaryPictureLine(doc(0, 0, 1), 'America/New_York')).toBe('Tue, Dec 29 · 1 min');
  });
});
