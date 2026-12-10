import { describe, expect, it } from 'vitest';
import { applyPlannedSwaps, detachRedoneLogs, pendingSwapNote, swapText } from './workout-swaps';

const PLANNED = '11111111-1111-4111-8111-111111111111';
const names = new Map([[PLANNED, 'Corrective – Cora']]);

describe('swapText', () => {
  it('a past workout swapped in for the planned one', () => {
    expect(swapText({ name: 'Monday Upper', replaces_workout_id: PLANNED, swap_kind: 'past' }, names)).toEqual({
      title: 'Swapped Corrective – Cora for Monday Upper',
      note: null,
    });
  });
  it('built their own instead', () => {
    expect(swapText({ name: 'Hotel gym workout', replaces_workout_id: PLANNED, swap_kind: 'own' }, names)).toEqual({
      title: 'Built their own: Hotel gym workout',
      note: 'Corrective – Cora was planned',
    });
  });
  it('not a swap', () => {
    expect(swapText({ name: 'Run', replaces_workout_id: null, swap_kind: null }, names)).toBeNull();
    expect(swapText({ name: 'Run', replaces_workout_id: PLANNED, swap_kind: 'teleport' }, names)).toBeNull();
  });
  it('the planned workout was deleted since', () => {
    expect(swapText({ name: 'Monday Upper', replaces_workout_id: PLANNED, swap_kind: 'past' }, new Map())?.title).toBe('Swapped in: Monday Upper');
  });
});

type Entry = { id: string; logId: string | null; swapped?: boolean; swappedFor?: string };

describe('applyPlannedSwaps', () => {
  const A = '22222222-2222-4222-8222-222222222222';
  const B = '33333333-3333-4333-8333-333333333333';
  const C = '44444444-4444-4444-8444-444444444444';
  const D = '55555555-5555-4555-8555-555555555555';
  const rows = [
    { workout_id: A, name: 'Upper B' },
    { workout_id: B, name: 'Lower A' },
    { workout_id: C, name: 'Push day' },
  ];

  it('marks a planned workout not done yet with the chosen workout name', () => {
    const [entry] = applyPlannedSwaps<Entry>([{ id: A, logId: null }], rows);
    expect(entry?.swappedFor).toBe('Upper B');
  });
  it('a done workout or a completed swap log wins: no pending note', () => {
    const input: Entry[] = [{ id: B, logId: 'log-1' }, { id: C, logId: null, swapped: true }];
    const out = applyPlannedSwaps(input, rows);
    expect(out.map((e) => e.swappedFor)).toEqual([undefined, undefined]);
  });
  it('leaves workouts without a stored swap alone and never changes the input', () => {
    const input = [{ id: D, logId: null }, { id: A, logId: null }];
    const out = applyPlannedSwaps(input, rows);
    expect(out[0]).toEqual({ id: D, logId: null });
    expect(input[1]).toEqual({ id: A, logId: null });
    expect(out[1]).toEqual({ id: A, logId: null, swappedFor: 'Upper B' });
  });
  it('the planned workout itself in progress wins: no pending note', () => {
    const [entry] = applyPlannedSwaps<Entry & { inProgress?: boolean }>([{ id: A, logId: null, inProgress: true }], rows);
    expect(entry?.swappedFor).toBeUndefined();
  });
  it('no rows: unchanged', () => {
    expect(applyPlannedSwaps([{ id: A, logId: null }], [])).toEqual([{ id: A, logId: null }]);
  });
});

describe('pendingSwapNote', () => {
  const today = '2026-12-02';
  const YET = { chip: 'Swapped · not done yet', line: 'Client swapped to Upper B', spoken: 'Swapped, not done yet: client swapped to Upper B', past: false };
  it('today or later: not done yet', () => {
    expect(pendingSwapNote({ logId: null, swappedFor: 'Upper B' }, today, today)).toEqual(YET);
    expect(pendingSwapNote({ logId: null, swappedFor: 'Upper B' }, '2026-12-03', today)).toEqual(YET);
  });
  it('a past day: not done (never Missed)', () => {
    expect(pendingSwapNote({ logId: null, swappedFor: 'Upper B' }, '2026-12-01', today)).toEqual({
      chip: 'Swapped · not done',
      line: 'Client swapped to Upper B',
      spoken: 'Swapped, not done: client swapped to Upper B',
      past: true,
    });
  });
  it('today not known yet: not done yet', () => {
    expect(pendingSwapNote({ logId: null, swappedFor: 'Upper B' }, '2026-12-01', null)).toEqual(YET);
  });
  it('none when done, swapped by a completed log, or no stored swap', () => {
    expect(pendingSwapNote({ logId: 'log-1', swappedFor: 'Upper B' }, today, today)).toBeNull();
    expect(pendingSwapNote({ logId: null, swapped: true, swappedFor: 'Upper B' }, today, today)).toBeNull();
    expect(pendingSwapNote({ logId: null }, today, today)).toBeNull();
  });
  it('none while the planned workout itself is in progress', () => {
    expect(pendingSwapNote({ logId: null, inProgress: true, swappedFor: 'Upper B' }, today, today)).toBeNull();
  });
});

describe('detachRedoneLogs (#68)', () => {
  const base = { name: 'Leg Day', loggedByCoach: false };
  const mon = { ...base, id: 'mon', logId: 'log-leg', finishedAt: '2026-12-08T11:10:00Z', durationS: 4200, loggedExercises: 6, changes: { x: 1 } };
  const late = { ...base, id: 'late', logId: 'log-late', finishedAt: '2026-12-09T11:00:00Z', durationS: 3000 };
  const plain = { ...base, id: 'plain', logId: null };

  it('keeps a swapped workout Swapped and moves its own later log to the day it finished', () => {
    const out = detachRedoneLogs([mon, late, plain], new Set(['mon']), new Map([['log-leg', 'Client A - Leg Day']]));
    expect(out.entries[0]).toEqual({ ...base, id: 'mon', logId: null, loggedByCoach: false, swapped: true });
    expect(out.moved).toEqual([{ id: 'log-leg', name: 'Client A - Leg Day', finishedAt: '2026-12-08T11:10:00Z', durationS: 4200 }]);
    // An unswapped late catch-up keeps its day; a workout with no log is untouched.
    expect(out.entries[1]).toBe(late);
    expect(out.entries[2]).toBe(plain);
  });

  it('keeps a log finished outside the days read on its card', () => {
    const win = { from: '2026-12-06T00:00:00Z', to: '2026-12-08T00:00:00Z' };
    const out = detachRedoneLogs([mon], new Set(['mon']), new Map(), win);
    expect(out.entries[0]).toBe(mon);
    expect(out.moved).toEqual([]);
    expect(detachRedoneLogs([mon], new Set(['mon']), new Map(), { ...win, to: '2026-12-10T00:00:00Z' }).moved).toHaveLength(1);
  });

  it('keeps a Sunday swap redone on the next Monday on its card in a Mon–Sun grid', () => {
    // load-training's grid window for 7–13 Dec: every zone sees the day inside the grid.
    const grid = { from: '2026-12-07T12:00:00Z', to: '2026-12-13T10:00:00Z' };
    const sun = { ...base, id: 'sun', logId: 'log-sun', finishedAt: '2026-12-14T11:00:00Z', durationS: 3600 };
    expect(detachRedoneLogs([sun], new Set(['sun']), new Map(), grid).entries[0]).toBe(sun);
    expect(detachRedoneLogs([mon], new Set(['mon']), new Map(), grid).moved).toHaveLength(1);
  });

  it('falls back to the planned name', () => {
    expect(detachRedoneLogs([mon], new Set(['mon']), new Map()).moved[0]?.name).toBe('Leg Day');
  });
});
