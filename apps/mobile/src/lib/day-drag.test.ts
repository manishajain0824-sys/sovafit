import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IsoDate } from '@caltracker/shared';
import { createDayDrag, LET_GO_MS, type DayDragHost } from './day-drag';

const FRI = '2026-12-25' as IsoDate;
const SAT = '2026-12-26' as IsoDate;
const SUN = '2026-12-27' as IsoDate;
const NEXT = '2026-12-28' as IsoDate;

/** Four rows, 50 pt high, 60 apart. `top` moves them all, as a scrolled page does. */
function setup({ top = 100, days = [FRI, SAT, SUN, NEXT], bounds }: { top?: number; days?: IsoDate[]; bounds?: { y: number; height: number } } = {}) {
  const at = { top };
  const seen = { from: null as IsoDate | null, over: null as IsoDate | null };
  const refused = new Set<IsoDate>([NEXT]);
  const later: (() => void)[] = [];
  const opts = { slowMeasure: false };
  const onDrop = vi.fn();
  const onReturn = vi.fn();
  const onMove = vi.fn();
  const host: DayDragHost = {
    days: () => days,
    chip: (d) => ({
      measureInWindow: (cb) => {
        const run = () => cb(10, at.top + days.indexOf(d) * 60, 300, 50);
        if (opts.slowMeasure) later.push(run);
        else run();
      },
    }),
    bounds: () => (bounds ? { measureInWindow: (cb) => cb(0, bounds.y, 400, bounds.height) } : null),
    canLift: (d) => !refused.has(d),
    canDrop: (a, b) => a !== b && !refused.has(a) && !refused.has(b),
    onFrom: (d) => (seen.from = d),
    onOver: (d) => (seen.over = d),
    onMove,
    onReturn,
    onDrop,
  };
  const drag = createDayDrag(host);
  /** The middle of a row, as the gesture reports it. */
  const over = (d: IsoDate, dy = 0) => ({ moveX: 100, moveY: at.top + days.indexOf(d) * 60 + 25 + dy, dx: 1, dy: 2 });
  return { at, seen, refused, later, opts, onDrop, onReturn, onMove, drag, over, pan: drag.pan };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('holding and dragging a day', () => {
  it('leaves the touch alone until a day is held, so a quick swipe scrolls', () => {
    const { pan, drag } = setup();
    expect(pan.onStartShouldSetPanResponder()).toBe(false);
    expect(pan.onMoveShouldSetPanResponderCapture()).toBe(false);
    drag.pickUp(FRI);
    expect(pan.onMoveShouldSetPanResponderCapture()).toBe(true);
  });
  it('keeps the touch while a day is lifted: nothing else may take it, native scrolling included', () => {
    const { pan, drag } = setup();
    drag.pickUp(FRI);
    expect(pan.onPanResponderTerminationRequest()).toBe(false);
    expect(pan.onShouldBlockNativeResponder()).toBe(true);
  });
  it('follows the finger, marks the day under it and trades once on letting go', () => {
    const { pan, drag, seen, over, onDrop, onReturn, onMove } = setup();
    drag.pickUp(FRI);
    expect(seen.from).toBe(FRI);
    pan.onPanResponderGrant();
    pan.onPanResponderMove(null, over(SAT));
    expect(seen.over).toBe(SAT);
    expect(onMove).toHaveBeenLastCalledWith(1, 2);
    pan.onPanResponderRelease();
    pan.onPanResponderRelease();
    expect(onDrop).toHaveBeenCalledTimes(1);
    expect(onDrop).toHaveBeenCalledWith(FRI, SAT);
    expect(onReturn).not.toHaveBeenCalled();
    expect(seen).toEqual({ from: null, over: null });
  });
  it('does not pick up a day that may not move', () => {
    const { drag, seen } = setup();
    drag.pickUp(NEXT);
    expect(seen.from).toBeNull();
  });
  it('goes back over a day that may not take it, and over nothing', () => {
    const { pan, drag, seen, over, onDrop, onReturn } = setup();
    drag.pickUp(FRI);
    pan.onPanResponderGrant();
    pan.onPanResponderMove(null, over(SAT));
    pan.onPanResponderMove(null, over(NEXT));
    expect(seen.over).toBeNull();
    pan.onPanResponderRelease();
    expect(onDrop).not.toHaveBeenCalled();
    expect(onReturn).toHaveBeenCalledWith(FRI);
  });
  it('a hold let go without moving puts the day back', () => {
    const { drag, seen, onReturn } = setup();
    drag.pickUp(FRI);
    drag.letGo();
    vi.advanceTimersByTime(LET_GO_MS);
    expect(seen.from).toBeNull();
    expect(onReturn).toHaveBeenCalledWith(FRI);
  });
  it('the chip letting go because the drag took over does not end the drag', () => {
    const { drag, pan, seen } = setup();
    drag.pickUp(FRI);
    drag.letGo();
    pan.onPanResponderGrant();
    vi.advanceTimersByTime(LET_GO_MS);
    expect(seen.from).toBe(FRI);
  });
  it('a plain tap (nothing lifted) ends nothing', () => {
    const { drag, onReturn } = setup();
    drag.letGo();
    vi.advanceTimersByTime(LET_GO_MS);
    expect(onReturn).not.toHaveBeenCalled();
  });
});

describe('edge cases', () => {
  it('works on a scrolled page: the rows are measured where they are when lifted', () => {
    const { at, drag, pan, over, onDrop } = setup();
    at.top = -80;
    drag.pickUp(SAT);
    pan.onPanResponderGrant();
    pan.onPanResponderMove(null, over(SUN));
    pan.onPanResponderRelease();
    expect(onDrop).toHaveBeenCalledWith(SAT, SUN);
  });
  it('never drops on a row scrolled out of sight (under the bottom button)', () => {
    const { drag, pan, over, seen, onDrop } = setup({ bounds: { y: 0, height: 200 } });
    drag.pickUp(FRI);
    pan.onPanResponderGrant();
    pan.onPanResponderMove(null, over(SUN)); // y 245, under the footer
    expect(seen.over).toBeNull();
    pan.onPanResponderRelease();
    expect(onDrop).not.toHaveBeenCalled();
  });
  it('the gesture being cancelled puts the day back, even over a day that would take it', () => {
    const { drag, pan, over, seen, onDrop, onReturn } = setup();
    drag.pickUp(FRI);
    pan.onPanResponderGrant();
    pan.onPanResponderMove(null, over(SAT));
    pan.onPanResponderTerminate();
    expect(onDrop).not.toHaveBeenCalled();
    expect(onReturn).toHaveBeenCalledWith(FRI);
    expect(seen).toEqual({ from: null, over: null });
  });
  it('the sheet closing mid-drag drops it: letting go later changes nothing', () => {
    const { drag, pan, over, seen, onDrop, onReturn } = setup();
    drag.pickUp(FRI);
    pan.onPanResponderGrant();
    pan.onPanResponderMove(null, over(SAT));
    drag.cancel();
    pan.onPanResponderMove(null, over(SAT));
    pan.onPanResponderRelease();
    expect(seen).toEqual({ from: null, over: null });
    expect(onDrop).not.toHaveBeenCalled();
    expect(onReturn).toHaveBeenCalledTimes(1);
  });
  it('a refresh that starts or finishes the lifted day puts it back', () => {
    const { drag, pan, refused, seen, onReturn } = setup();
    drag.pickUp(FRI);
    pan.onPanResponderGrant();
    refused.add(FRI);
    drag.refresh();
    expect(seen.from).toBeNull();
    expect(onReturn).toHaveBeenCalledWith(FRI);
  });
  it('a refresh that rules out the day under the finger clears its outline and the drop', () => {
    const { drag, pan, over, refused, seen, onDrop } = setup();
    drag.pickUp(FRI);
    pan.onPanResponderGrant();
    pan.onPanResponderMove(null, over(SAT));
    refused.add(SAT);
    drag.refresh();
    expect(seen).toEqual({ from: FRI, over: null });
    pan.onPanResponderRelease();
    expect(onDrop).not.toHaveBeenCalled();
  });
  it('checks the target once more on letting go', () => {
    const { drag, pan, over, refused, onDrop, onReturn } = setup();
    drag.pickUp(FRI);
    pan.onPanResponderGrant();
    pan.onPanResponderMove(null, over(SAT));
    refused.add(SAT);
    pan.onPanResponderRelease();
    expect(onDrop).not.toHaveBeenCalled();
    expect(onReturn).toHaveBeenCalledWith(FRI);
  });
  it('a refresh that moves the rows measures them again', () => {
    const { at, drag, pan, over, seen } = setup();
    drag.pickUp(FRI);
    pan.onPanResponderGrant();
    at.top = 400;
    drag.refresh();
    pan.onPanResponderMove(null, over(SUN));
    expect(seen.over).toBe(SUN);
  });
  it('a late measurement of an ended drag is ignored', () => {
    const { at, opts, later, drag, pan, over, seen } = setup();
    opts.slowMeasure = true;
    drag.pickUp(FRI);
    const old = later.splice(0);
    drag.cancel();
    opts.slowMeasure = false;
    at.top = 400;
    drag.pickUp(FRI);
    at.top = 0;
    old.forEach((run) => run());
    at.top = 400;
    pan.onPanResponderGrant();
    pan.onPanResponderMove(null, over(SAT));
    expect(seen.over).toBe(SAT);
  });
});
