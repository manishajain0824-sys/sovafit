import { describe, expect, it } from 'vitest';
import { emptyWorkout } from '@caltracker/shared';
import {
  NO_DAY_SWAP,
  TODAY_SWAP_POLICY,
  applyDaySwap,
  clientToday,
  daySwapReducer,
  programDayOn,
  swapLabel,
  swapTouches,
  todaySwapCheck,
  type DaySwap,
  type DaySwapState,
} from './day-swap';

const P = 'program-1';
let n = 0;
const lib = emptyWorkout(() => `id-${++n}`, 'Full Body');
const trade: DaySwap = { kind: 'days', programId: P, week: 1, dayA: 4, dayB: 2 };
const pickLib: DaySwap = { kind: 'library', programId: P, week: 1, day: 3, slotId: 's3', doc: lib };

describe('daySwapReducer (pending whole-day swap)', () => {
  it('a pick becomes the pending swap, days in order', () => {
    const s = daySwapReducer(NO_DAY_SWAP, { type: 'pick', swap: trade });
    expect(s.pending).toEqual({ ...trade, dayA: 2, dayB: 4 });
    expect(s.saving).toBe(false);
  });

  it('refuses a day with itself or outside 1-7', () => {
    expect(daySwapReducer(NO_DAY_SWAP, { type: 'pick', swap: { ...trade, dayB: 4 } })).toBe(NO_DAY_SWAP);
    expect(daySwapReducer(NO_DAY_SWAP, { type: 'pick', swap: { ...trade, dayB: 8 } })).toBe(NO_DAY_SWAP);
    expect(daySwapReducer(NO_DAY_SWAP, { type: 'pick', swap: { ...pickLib, day: 0 } })).toBe(NO_DAY_SWAP);
  });

  it('Discard drops the pending swap (nothing was saved)', () => {
    const s = daySwapReducer(daySwapReducer(NO_DAY_SWAP, { type: 'pick', swap: pickLib }), { type: 'discard' });
    expect(s).toEqual(NO_DAY_SWAP);
  });

  it('while saving, picks and Discard are ignored', () => {
    const picked = daySwapReducer(NO_DAY_SWAP, { type: 'pick', swap: pickLib });
    const saving = daySwapReducer(picked, { type: 'saveStart' });
    expect(saving.saving).toBe(true);
    expect(daySwapReducer(saving, { type: 'discard' })).toBe(saving);
    expect(daySwapReducer(saving, { type: 'pick', swap: trade })).toBe(saving);
    expect(daySwapReducer(saving, { type: 'saveStart' })).toBe(saving);
  });

  it('a save that worked clears it; a failed save keeps it to try again', () => {
    const saving: DaySwapState = { pending: trade, saving: true };
    expect(daySwapReducer(saving, { type: 'saveEnd', ok: true })).toEqual(NO_DAY_SWAP);
    expect(daySwapReducer(saving, { type: 'saveEnd', ok: false })).toEqual({ pending: trade, saving: false });
  });

  it('saveStart with nothing pending, and saveEnd when not saving, change nothing', () => {
    expect(daySwapReducer(NO_DAY_SWAP, { type: 'saveStart' })).toBe(NO_DAY_SWAP);
    const picked: DaySwapState = { pending: trade, saving: false };
    expect(daySwapReducer(picked, { type: 'saveEnd', ok: true })).toBe(picked);
  });
});

describe('applyDaySwap (screen preview only)', () => {
  const slots = [
    { id: 's2', week: 1, day: 2, workoutId: 'w2', workoutName: 'Lower A' },
    { id: 's3', week: 1, day: 3, workoutId: 'w3', workoutName: 'Upper B' },
    { id: 's4a', week: 1, day: 4, workoutId: 'w4', workoutName: 'Push' },
    { id: 's4b', week: 1, day: 4, workoutId: 'w5', workoutName: 'Core' },
    { id: 'x2', week: 2, day: 2, workoutId: 'w2', workoutName: 'Lower A' },
  ];

  it('trades every slot of the two days of that week only', () => {
    const out = applyDaySwap(slots, { ...trade, dayA: 2, dayB: 4 }, P);
    expect(out.map((s) => [s.id, s.day])).toEqual([['s2', 4], ['s3', 3], ['s4a', 2], ['s4b', 2], ['x2', 2]]);
    expect(slots[0]!.day).toBe(2); // input untouched
  });

  it('puts the Library workout on that one slot', () => {
    const out = applyDaySwap(slots, pickLib, P);
    expect(out.find((s) => s.id === 's3')).toMatchObject({ workoutId: lib.id, workoutName: 'Full Body' });
    expect(out.filter((s) => s.workoutId === lib.id)).toHaveLength(1);
  });

  it('nothing pending, or another program: unchanged', () => {
    expect(applyDaySwap(slots, null, P)).toEqual(slots);
    expect(applyDaySwap(slots, trade, 'other')).toEqual(slots);
  });

  it('swapTouches and swapLabel', () => {
    const t: DaySwap = { ...trade, dayA: 2, dayB: 4 };
    expect(swapTouches(t, P, 1, 4)).toBe(true);
    expect(swapTouches(t, P, 1, 3)).toBe(false);
    expect(swapTouches(t, P, 2, 4)).toBe(false);
    expect(swapTouches(t, 'other', 1, 4)).toBe(false);
    expect(swapLabel(t, 1)).toBe('Day 2 and Day 4');
    expect(swapLabel(t, 2)).toBe('Week 1, Day 2 and Day 4');
    expect(swapLabel(pickLib, 1)).toBe('Day 3: Full Body');
  });
});

describe('today swap policy (owner decision pending)', () => {
  const today = { 2: 3, 5: 1 };

  it('defaults to warn', () => {
    expect(TODAY_SWAP_POLICY).toBe('warn');
  });

  it('allow: never a note, never disabled', () => {
    expect(todaySwapCheck('allow', [2, 4], today)).toEqual({ disabled: false, message: null });
  });

  it('warn: a note naming the day and clients, still pickable', () => {
    const c = todaySwapCheck('warn', [4, 2], today);
    expect(c.disabled).toBe(false);
    expect(c.message).toBe('Day 2 is today for 3 clients who haven’t logged it yet. Swapping can give them two workouts today.');
  });

  it('block: disabled with the reason', () => {
    const c = todaySwapCheck('block', [5, 2], today);
    expect(c.disabled).toBe(true);
    expect(c.message).toBe('Can’t swap: Day 2 is today for 3 clients who haven’t logged it yet; Day 5 is today for 1 client who hasn’t logged it yet.');
  });

  it('one client reads "client who hasn’t", more read "clients who haven’t" (warn and block)', () => {
    expect(todaySwapCheck('warn', [5], today).message).toBe('Day 5 is today for 1 client who hasn’t logged it yet. Swapping can give them two workouts today.');
    expect(todaySwapCheck('block', [5], today).message).toBe('Can’t swap: Day 5 is today for 1 client who hasn’t logged it yet.');
    expect(todaySwapCheck('block', [2], today).message).toBe('Can’t swap: Day 2 is today for 3 clients who haven’t logged it yet.');
  });

  it('every mode: no note when neither day is anyone’s unlogged today', () => {
    for (const p of ['allow', 'warn', 'block'] as const) expect(todaySwapCheck(p, [3, 4], today)).toEqual({ disabled: false, message: null });
  });
});

describe('client today and program day', () => {
  const now = new Date('2026-12-17T20:30:00Z');

  it('uses the first known zone, skipping UTC and unknown zones', () => {
    expect(clientToday(['Asia/Kolkata'], now)).toBe('2026-12-18'); // 02:00 next day in India
    expect(clientToday(['UTC', 'Nowhere/Zone', 'America/New_York'], now)).toBe('2026-12-17');
  });

  it('no zone known: the day after UTC’s today (as Live Sync)', () => {
    expect(clientToday([null, 'UTC'], now)).toBe('2026-12-18');
  });

  it('program week and day from the start date', () => {
    expect(programDayOn('2026-12-14', '2026-12-14')).toEqual({ week: 1, day: 1 });
    expect(programDayOn('2026-12-14', '2026-12-17')).toEqual({ week: 1, day: 4 });
    expect(programDayOn('2026-12-01', '2026-12-17')).toEqual({ week: 3, day: 3 });
    expect(programDayOn('2026-12-18', '2026-12-17')).toBeNull();
  });
});
