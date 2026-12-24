import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IsoDate } from '@caltracker/shared';
import { createDayTrade, type DayUndo } from './day-trade';

const THU = '2026-12-24' as IsoDate;
const FRI = '2026-12-25' as IsoDate;
const once = { a: THU, b: FRI, undoing: false, message: 'Swapped Thu and Fri' };

function setup(screenReader = false) {
  let undo: DayUndo | null = null;
  const swap = vi.fn<(a: IsoDate, b: IsoDate) => Promise<void>>(() => Promise.resolve());
  const announce = vi.fn();
  const t = createDayTrade({ swap, onUndo: (u) => (undo = u), screenReader: () => Promise.resolve(screenReader), announce });
  return { t, swap, announce, undo: () => undo };
}
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('trading two days', () => {
  it('trades, then offers Undo for the usual time', async () => {
    const s = setup();
    expect(await s.t.trade(once)).toEqual({ ok: true });
    expect(s.undo()).toEqual({ a: THU, b: FRI, message: 'Swapped Thu and Fri' });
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
