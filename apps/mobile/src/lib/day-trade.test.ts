import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IsoDate } from '@caltracker/shared';
import { createDayTrade, type DayTrade, type DayUndo } from './day-trade';
import { swapDays } from './day-swap-logic';
import type { PlannedSwap } from './workout-swap-logic';

const THU = '2026-12-24' as IsoDate;
const FRI = '2026-12-25' as IsoDate;
const once = { a: THU, b: FRI, undoing: false, message: 'Swapped Thu and Fri', before: [] };

type Row = { id: string; scheduledOn: IsoDate };
function setup(screenReader = false) {
  let undo: DayUndo | null = null;
  const swap = vi.fn<(a: IsoDate, b: IsoDate) => Promise<void>>(() => Promise.resolve());
  const announce = vi.fn();
  const read = vi.fn(() => Promise.resolve({ today: THU, rows: [] as Row[] }));
  const t = createDayTrade({ swap, read, onUndo: (u) => (undo = u), screenReader: () => Promise.resolve(screenReader), announce });
  return { t, swap, announce, undo: () => undo };
}
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('trading two days', () => {
  it('trades, then offers Undo for the usual time', async () => {
    const s = setup();
    expect(await s.t.trade(once)).toEqual({ ok: true });
    expect(s.undo()).toMatchObject({ a: THU, b: FRI, message: 'Swapped Thu and Fri' });
    await vi.advanceTimersByTimeAsync(5900);
    expect(s.undo()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(s.undo()).toBeNull();
  });
  it('keeps Undo until something else ends it when asked to (the Swap page): no timer', async () => {
    const s = setup();
    await s.t.trade({ ...once, keepUndo: true });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.undo()).not.toBeNull();
    s.t.dismissUndo();
    expect(s.undo()).toBeNull();
  });
  it('an earlier trade’s timer never ends a kept Undo', async () => {
    const s = setup();
    await s.t.trade(once);
    await s.t.trade({ ...once, keepUndo: true });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.undo()).not.toBeNull();
  });
  it('tells a screen reader about a kept Undo too', async () => {
    const s = setup(true);
    await s.t.trade({ ...once, keepUndo: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(s.announce).toHaveBeenCalledWith('Swapped Thu and Fri. Undo is available.');
  });
  it('a double tap trades once', async () => {
    const s = setup();
    const [first, second] = await Promise.all([s.t.trade(once), s.t.trade(once)]);
    expect(first).toEqual({ ok: true });
    expect(second).toBeNull();
    expect(s.swap).toHaveBeenCalledTimes(1);
  });
  it('a refusal puts the days back, says why and offers no Undo', async () => {
    const s = setup();
    s.swap.mockRejectedValueOnce(Object.assign(new Error('x'), { code: '22023' }));
    const putBack = vi.fn();
    const after = vi.fn();
    expect(await s.t.trade({ ...once, show: () => putBack, after })).toEqual({
      ok: false,
      message: 'That can’t move: a day has passed or its workout was already started or finished.',
      days: 'before',
    });
    expect(putBack).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    expect(s.undo()).toBeNull();
    expect(await s.t.trade(once)).toEqual({ ok: true });
  });
  it('an undo is the same trade and offers no other Undo', async () => {
    const s = setup();
    await s.t.trade(once);
    await s.t.trade({ ...once, undoing: true });
    expect(s.swap).toHaveBeenCalledTimes(2);
    expect(s.undo()).toBeNull();
  });
  it('tells a screen reader and keeps Undo longer', async () => {
    const s = setup(true);
    await s.t.trade(once);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.announce).toHaveBeenCalledWith('Swapped Thu and Fri. Undo is available.');
    await vi.advanceTimersByTimeAsync(13000);
    expect(s.undo()).not.toBeNull();
  });
});

// The Swap page against a server that really holds the days: answers and requests can be lost.
const CORE: PlannedSwap = { workoutId: 'zone2', sourceKind: 'coach', sourceId: 'core', name: 'Core' };
const NO_SIGNAL = { ok: false, message: 'Couldn’t swap the days. Check your connection and try again.' };
const PLAN_CHANGED = { ok: false, message: 'Your plan changed, so nothing was moved.', days: 'before' };
const GONE = Object.assign(new Error('set planned swap: That workout isn\'t yours to swap in'), { code: '42501' });
const NO_UNDO = { ok: false, message: 'Couldn’t undo. Check your connection and try again.' };

function page() {
  const START: Row[] = [
    { id: 'zone2', scheduledOn: THU },
    { id: 'legs', scheduledOn: FRI },
  ];
  const server = { rows: START, picks: [] as PlannedSwap[], today: THU, offline: false, loseReply: false, refuse: null as string | null, storeFails: false };
  const swap = vi.fn((a: IsoDate, b: IsoDate) => {
    if (server.offline) return Promise.reject(new Error('no signal'));
    if (server.refuse) return Promise.reject(Object.assign(new Error('x'), { code: server.refuse }));
    const moved = server.rows.filter((r) => r.scheduledOn === a || r.scheduledOn === b).map((r) => r.id);
    server.rows = swapDays(server.rows, a, b);
    server.picks = server.picks.filter((s) => !moved.includes(s.workoutId));
    if (!server.loseReply) return Promise.resolve();
    server.offline = true;
    return Promise.reject(Object.assign(new Error('Network request failed'), { code: '' }));
  });
  const read = vi.fn(() => (server.offline ? Promise.reject(new Error('no signal')) : Promise.resolve({ today: server.today, rows: server.rows })));
  const restore = vi.fn((picks: readonly PlannedSwap[]) => {
    if (server.offline || server.storeFails) return Promise.reject(Object.assign(new Error('x'), { code: '42501' }));
    server.picks = [...server.picks, ...picks];
    return Promise.resolve();
  });
  let undo: DayUndo | null = null;
  const t = createDayTrade({ swap, read, onUndo: (u) => (undo = u), screenReader: () => Promise.resolve(false), announce: vi.fn() });
  const base = { a: THU, b: FRI, message: 'Swapped Thu and Fri', keepUndo: true, restore };
  return {
    server,
    swap,
    read,
    undo: () => undo,
    popUpClosed: () => t.startUndoTimer(),
    /** `before` is what the page shows. */
    trade: (before: Row[] = START, more: Partial<DayTrade> = {}) => t.trade({ ...base, undoing: false, before, picks: server.picks, ...more }),
    restore,
    tapUndo: (more: Partial<DayTrade> = {}) => t.trade({ ...base, undoing: true, before: undo?.rows ?? [], undo, ...more }),
    day: (d: IsoDate) => server.rows.filter((r) => r.scheduledOn === d).map((r) => r.id),
    online: () => Object.assign(server, { offline: false, loseReply: false }),
  };
}

describe('an answer that never came', () => {
  it('reads the days at once: a trade that was made counts as made, with its Undo', async () => {
    const p = page();
    p.server.loseReply = true;
    p.read.mockImplementationOnce(() => Promise.resolve({ today: THU, rows: p.server.rows }));
    expect(await p.trade()).toEqual({ ok: true });
    expect(p.undo()).toMatchObject({ a: THU, b: FRI });
  });
  it('a second try never swaps back: it reads first, and finds the trade made', async () => {
    const p = page();
    p.server.loseReply = true;
    expect(await p.trade()).toEqual({ ...NO_SIGNAL, days: 'unknown' });
    p.online();
    expect(await p.trade()).toEqual({ ok: true });
    expect(p.swap).toHaveBeenCalledTimes(1);
    expect(p.day(THU)).toEqual(['legs']);
  });
  it('makes no new trade until a read has succeeded', async () => {
    const p = page();
    p.server.offline = true;
    await p.trade();
    p.swap.mockClear();
    expect(await p.trade()).toEqual({ ...NO_SIGNAL, days: 'unknown' });
    expect(p.swap).not.toHaveBeenCalled();
    p.online();
    expect(await p.trade()).toEqual({ ok: true });
    expect(p.day(THU)).toEqual(['legs']);
  });
  it('another trade after it is not made on days that turn out to have changed', async () => {
    const p = page();
    p.server.loseReply = true;
    await p.trade();
    p.online();
    const SAT = '2026-12-26' as IsoDate;
    const putBack = vi.fn();
    expect(await p.trade(undefined, { b: SAT, show: () => putBack })).toEqual(PLAN_CHANGED);
    expect(putBack).toHaveBeenCalledTimes(1);
    expect(p.swap).toHaveBeenCalledTimes(1);
  });
  it('a trade of other days doesn’t settle it: the first one still never swaps back', async () => {
    const p = page();
    const [SAT, SUN] = ['2026-12-26', '2026-12-27'] as IsoDate[];
    p.server.rows = [...p.server.rows, { id: 'run', scheduledOn: SAT }];
    const shown = p.server.rows;
    p.server.loseReply = true;
    await p.trade(shown);
    p.online();
    expect(await p.trade(shown, { a: SAT, b: SUN })).toEqual({ ok: true });
    expect(await p.trade(shown)).toEqual({ ok: true });
    expect(p.day(THU)).toEqual(['legs']);
  });
  it('two lost trades: finding out about one doesn’t forget the other', async () => {
    const p = page();
    const [SAT, SUN] = ['2026-12-26', '2026-12-27'] as IsoDate[];
    p.server.rows = [...p.server.rows, { id: 'run', scheduledOn: '2026-12-26' }];
    const shown = p.server.rows;
    const other = { a: SAT, b: SUN } as Partial<DayTrade>;
    p.server.loseReply = true;
    await p.trade(shown);
    p.online();
    p.server.loseReply = true;
    p.read.mockImplementationOnce(() => Promise.resolve({ today: THU, rows: p.server.rows }));
    await p.trade(shown, other);
    p.online();
    expect(await p.trade(shown, other)).toEqual({ ok: true });
    expect(await p.trade(shown)).toEqual({ ok: true });
    expect(p.swap).toHaveBeenCalledTimes(2);
    expect(p.day(THU)).toEqual(['legs']);
    expect(p.day('2026-12-27')).toEqual(['run']);
  });
  it('a refusal is an answer: the next trade needs no read', async () => {
    const p = page();
    p.server.refuse = '22023';
    expect(await p.trade()).toMatchObject({ ok: false, days: 'before' });
    p.server.refuse = null;
    expect(await p.trade()).toEqual({ ok: true });
    expect(p.read).not.toHaveBeenCalled();
  });
  it('the week strip is guarded too', async () => {
    const p = page();
    p.server.loseReply = true;
    await p.trade(undefined, { keepUndo: false });
    p.online();
    expect(await p.trade(undefined, { keepUndo: false })).toEqual({ ok: true });
    expect(p.swap).toHaveBeenCalledTimes(1);
  });
});

describe('Undo on the Swap page', () => {
  it('brings back the workout picked for today', async () => {
    const p = page();
    p.server.picks = [CORE];
    await p.trade();
    expect(p.server.picks).toEqual([]);
    expect(await p.tapUndo()).toEqual({ ok: true });
    expect(p.day(THU)).toEqual(['zone2']);
    expect(p.server.picks).toEqual([CORE]);
    expect(p.undo()).toBeNull();
  });
  it('still knows the pick when the trade’s answer was lost', async () => {
    const p = page();
    p.server.picks = [CORE];
    p.server.loseReply = true;
    await p.trade();
    p.online();
    await p.trade(undefined, { picks: [] });
    await p.tapUndo();
    expect(p.server.picks).toEqual([CORE]);
  });
  it('says so when the pick can’t be stored again; the next Undo stores only the pick', async () => {
    const p = page();
    p.server.picks = [CORE];
    await p.trade();
    p.server.storeFails = true;
    expect(await p.tapUndo()).toEqual({ ...NO_UNDO, days: 'traded' });
    expect(p.day(THU)).toEqual(['zone2']);
    expect(p.undo()).not.toBeNull();
    p.server.storeFails = false;
    expect(await p.tapUndo()).toEqual({ ok: true });
    expect(p.server.picks).toEqual([CORE]);
    expect(p.day(THU)).toEqual(['zone2']);
    expect(p.swap).toHaveBeenCalledTimes(2);
  });
  it('stores only the pick next time: the days on the screen are back already, so they don’t flip', async () => {
    const p = page();
    p.server.picks = [CORE];
    const show = vi.fn(() => () => undefined);
    await p.trade();
    p.server.storeFails = true;
    await p.tapUndo({ show });
    expect(show).toHaveBeenCalledTimes(1);
    expect(p.undo()).toMatchObject({ daysBack: true });
    await p.tapUndo({ show });
    p.server.offline = true;
    expect(await p.tapUndo({ show })).toEqual({ ...NO_UNDO, days: 'before' });
    expect(p.undo()).toMatchObject({ daysBack: true });
    expect(show).toHaveBeenCalledTimes(1);
  });
  it('never trades again for a pick alone, whatever happened to the days', async () => {
    const p = page();
    p.server.picks = [CORE];
    await p.trade();
    p.server.storeFails = true;
    await p.tapUndo();
    p.server.rows = swapDays(p.server.rows, THU, FRI);
    expect(await p.tapUndo()).toEqual(PLAN_CHANGED);
    expect(p.swap).toHaveBeenCalledTimes(2);
  });
  it('says when the picked workout is gone, and goes: the days are back', async () => {
    const p = page();
    p.server.picks = [CORE];
    await p.trade();
    p.restore.mockRejectedValueOnce(GONE);
    expect(await p.tapUndo()).toEqual({ ok: false, message: 'That workout isn’t available any more.', days: 'traded' });
    expect(p.day(THU)).toEqual(['zone2']);
    expect(p.undo()).toBeNull();
  });
  it('leaves picks of other days alone', async () => {
    const p = page();
    p.server.picks = [{ ...CORE, workoutId: 'other' }];
    await p.trade();
    await p.tapUndo();
    expect(p.server.picks).toHaveLength(1);
  });
  it('moves nothing, and goes, when the coach changed one of the days meanwhile', async () => {
    const p = page();
    await p.trade();
    p.server.rows = [...p.server.rows, { id: 'new', scheduledOn: THU }];
    expect(await p.tapUndo()).toEqual(PLAN_CHANGED);
    expect(p.swap).toHaveBeenCalledTimes(1);
    expect(p.day(THU)).toEqual(['legs', 'new']);
    expect(p.undo()).toBeNull();
  });
  it('stays after a connection failure, and a second Undo never swaps again', async () => {
    const p = page();
    await p.trade();
    p.server.loseReply = true;
    expect(await p.tapUndo()).toEqual({ ...NO_UNDO, days: 'unknown' });
    expect(p.undo()).not.toBeNull();
    p.online();
    expect(await p.tapUndo()).toEqual({ ok: true });
    expect(p.day(THU)).toEqual(['zone2']);
    expect(p.undo()).toBeNull();
  });
  it('past midnight says the day has passed, and goes', async () => {
    const p = page();
    await p.trade();
    p.server.today = FRI;
    expect(await p.tapUndo()).toEqual({
      ok: false,
      message: 'Couldn’t undo: one of those days has passed or was already started, so the workouts stay where they are.',
      days: 'before',
    });
    expect(p.swap).toHaveBeenCalledTimes(1);
    expect(p.undo()).toBeNull();
  });
});

describe('Undo on the week strip: as on the Swap page, but for a while', () => {
  const strip = { keepUndo: false };
  it('brings the pick back, and offers a failed Undo again for its full time, then no longer', async () => {
    const p = page();
    p.server.picks = [CORE];
    await p.trade(undefined, strip);
    await vi.advanceTimersByTimeAsync(5000);
    p.server.offline = true;
    expect(await p.tapUndo(strip)).toMatchObject(NO_UNDO);
    // The pop-up that says so may stay open for long.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(p.undo()).not.toBeNull();
    p.popUpClosed();
    await vi.advanceTimersByTimeAsync(5900);
    expect(p.undo()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(p.undo()).toBeNull();
  });
  it('a retry in time finishes the Undo, and its old timer ends nothing later', async () => {
    const p = page();
    p.server.picks = [CORE];
    await p.trade(undefined, strip);
    p.server.storeFails = true;
    await p.tapUndo(strip);
    p.popUpClosed();
    p.server.storeFails = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(await p.tapUndo(strip)).toEqual({ ok: true });
    expect(p.server.picks).toEqual([CORE]);
    await p.trade(undefined, strip);
    await vi.advanceTimersByTimeAsync(5000);
    expect(p.undo()).not.toBeNull();
  });
  it('closing the pop-up twice, or one that was not about an Undo, starts nothing more', async () => {
    const p = page();
    await p.trade(undefined, strip);
    await vi.advanceTimersByTimeAsync(3000);
    p.popUpClosed();
    await vi.advanceTimersByTimeAsync(3100);
    expect(p.undo()).toBeNull();
    await p.trade([{ id: 'zone2', scheduledOn: FRI }, { id: 'legs', scheduledOn: THU }], strip);
    p.server.offline = true;
    await p.tapUndo(strip);
    p.popUpClosed();
    await vi.advanceTimersByTimeAsync(3000);
    p.popUpClosed();
    await vi.advanceTimersByTimeAsync(3100);
    expect(p.undo()).toBeNull();
  });
  it('the Swap page’s Undo gets no timer from it', async () => {
    const p = page();
    await p.trade();
    p.server.offline = true;
    await p.tapUndo();
    p.popUpClosed();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(p.undo()).not.toBeNull();
  });
  it('doesn’t flip days that a reload already shows back', async () => {
    const p = page();
    const START = p.server.rows;
    await p.trade(undefined, strip);
    p.server.loseReply = true;
    await p.tapUndo(strip);
    p.online();
    const show = vi.fn(() => () => undefined);
    expect(await p.tapUndo({ ...strip, before: START, show })).toEqual({ ok: true });
    expect(show).not.toHaveBeenCalled();
    expect(p.day(THU)).toEqual(['zone2']);
    expect(p.swap).toHaveBeenCalledTimes(2);
  });
});
