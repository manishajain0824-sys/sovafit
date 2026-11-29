import { describe, expect, it } from 'vitest';
import { emptyLog, swapLogEmpty, type WorkoutLogDoc } from '@caltracker/shared';
import {
  allowSwapFrom,
  logUnplannedVisible,
  parseCachedAllowSwap,
  swapButtonVisible,
  swappedLine,
  swapsByWorkout,
  swapSheetIntro,
} from './workout-swap-logic';

const TODAY = '2026-11-29';
const PLANNED = '11111111-1111-4111-8111-111111111111';
let n = 0;
const makeId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const NOW = '2026-11-29T15:00:00.000Z';

describe('swapButtonVisible', () => {
  const open = { allowSwap: true, scheduledOn: TODAY, today: TODAY, status: null, swapped: false };

  it('shows for today\'s open planned workout when the coach allows swapping', () => {
    expect(swapButtonVisible(open)).toBe(true);
  });
  it('never shows when the switch is off', () => {
    expect(swapButtonVisible({ ...open, allowSwap: false })).toBe(false);
  });
  it('only for today: never a later or an earlier day', () => {
    expect(swapButtonVisible({ ...open, scheduledOn: '2026-11-30' })).toBe(false);
    expect(swapButtonVisible({ ...open, scheduledOn: '2026-11-28' })).toBe(false);
  });
  it('not once the workout is started or done', () => {
    expect(swapButtonVisible({ ...open, status: { kind: 'in_progress', logId: 'l' } })).toBe(false);
    expect(swapButtonVisible({ ...open, status: { kind: 'done', logId: 'l', durationS: 60 } })).toBe(false);
  });
  it('not once it has been swapped', () => {
    expect(swapButtonVisible({ ...open, swapped: true })).toBe(false);
  });
});

describe('logUnplannedVisible', () => {
  it('follows the switch: hidden when off, shown when on', () => {
    expect(logUnplannedVisible(false)).toBe(false);
    expect(logUnplannedVisible(true)).toBe(true);
  });
});

describe('allowSwapFrom / parseCachedAllowSwap', () => {
  it('is off without a row, and off unless it is exactly true', () => {
    expect(allowSwapFrom(null)).toBe(false);
    expect(allowSwapFrom({ allow_workout_swap: false })).toBe(false);
    expect(allowSwapFrom({ allow_workout_swap: 'yes' })).toBe(false);
    expect(allowSwapFrom({ allow_workout_swap: true })).toBe(true);
  });
  it('reads the saved copy, null when there is none', () => {
    expect(parseCachedAllowSwap('true')).toBe(true);
    expect(parseCachedAllowSwap('false')).toBe(false);
    expect(parseCachedAllowSwap(null)).toBeNull();
    expect(parseCachedAllowSwap('junk')).toBeNull();
  });
});

describe('swapsByWorkout', () => {
  const server = [{ id: 'log-1', name: 'Monday Upper', replacesWorkoutId: PLANNED, swapKind: 'past' as const, status: 'completed' as const }];

  it('maps a server swap log to the planned workout it replaced', () => {
    expect(swapsByWorkout(server, null)).toEqual({ [PLANNED]: { logId: 'log-1', name: 'Monday Upper', kind: 'past', status: 'completed' } });
  });

  it('the phone\'s own swap in progress counts at once', () => {
    const local = swapLogEmpty('Hotel gym', PLANNED, makeId, NOW);
    expect(swapsByWorkout([], local)[PLANNED]).toMatchObject({ logId: local.id, name: 'Hotel gym', kind: 'own', status: 'in_progress' });
  });

  it('a finished swap still waiting to upload counts', () => {
    const pending: WorkoutLogDoc = { ...swapLogEmpty('Hotel gym', PLANNED, makeId, NOW), status: 'completed', finishedAt: NOW };
    expect(swapsByWorkout([], null, [pending])[PLANNED]?.status).toBe('completed');
  });

  it('a swap discarded on the phone gives the planned workout back', () => {
    const local: WorkoutLogDoc = { ...swapLogEmpty('Monday Upper', PLANNED, makeId, NOW), id: 'log-1', status: 'discarded' };
    expect(swapsByWorkout(server, local)).toEqual({});
  });

  it('an ordinary unplanned workout is not a swap', () => {
    expect(swapsByWorkout([], emptyLog('Run', makeId, NOW))).toEqual({});
  });
});

describe('words', () => {
  it('says what was done instead', () => {
    expect(swappedLine({ logId: 'l', name: 'Monday Upper', kind: 'past', status: 'completed' })).toBe('Swapped for Monday Upper');
    expect(swappedLine({ logId: 'l', name: 'Hotel gym', kind: 'own', status: 'in_progress' })).toBe('You built your own: Hotel gym');
    expect(swapSheetIntro('Corrective – Luis')).toBe('Corrective – Luis stays on today as “Swapped”, and your coach can see what you did instead.');
  });
});
