// Hold a day and drag it onto another: the one gesture behind the Workouts week strip and the Swap page's rows. No React
// and no rendering here (use-day-drag.ts wires it up); which days may move is the caller's (day-swap-logic.ts).
//
// A day is picked up by a press held DRAG_HOLD_MS on its chip or row (a Pressable's long press); only from then on does
// the pan claim the finger, so a quick swipe still scrolls the page. While a day is lifted nothing may take the touch:
// not another view, not a scroll view (onShouldBlockNativeResponder). If the system takes it anyway (a call, the app
// going to the background) the day goes back and nothing is traded.
import type { IsoDate } from '@caltracker/shared';
import { dayAt, type DayBox } from './day-swap-logic';

/** Touch and hold this long on a day to pick it up. */
export const DRAG_HOLD_MS = 350;
/** After the press ends, how long the pan has to take over before the hold counts as let go. */
export const LET_GO_MS = 60;

/** What a chip's ref gives: its place in the window (View.measureInWindow). */
export type Measurable = { measureInWindow: (cb: (x: number, y: number, width: number, height: number) => void) => void };

export type DayDragHost = {
  /** The days shown now, in order. */
  days: () => readonly IsoDate[];
  chip: (day: IsoDate) => Measurable | null;
  /** The part of the page that can be seen, when the days can scroll out of it: no drop outside it. */
  bounds?: () => Measurable | null;
  canLift: (day: IsoDate) => boolean;
  canDrop: (from: IsoDate, to: IsoDate) => boolean;
  onFrom: (day: IsoDate | null) => void;
  onOver: (day: IsoDate | null) => void;
  /** How far the finger has moved the lifted day. */
  onMove?: (dx: number, dy: number) => void;
  /** Let go where nothing changes, or cancelled: the day goes back to its place. */
  onReturn?: (from: IsoDate) => void;
  onDrop: (from: IsoDate, to: IsoDate) => void;
};

type Finger = { moveX: number; moveY: number; dx: number; dy: number };

export function createDayDrag(host: DayDragHost) {
  let from: IsoDate | null = null;
  let over: IsoDate | null = null;
  let panning = false;
  let boxes: DayBox[] = [];
  let seen: { x: number; y: number; width: number; height: number } | null = null;
  // Each lift (and each new measuring of it) has its own number, so a late answer of an older one is dropped.
  let round = 0;

  function setOver(next: IsoDate | null) {
    if (next === over) return;
    over = next;
    host.onOver(next);
  }

  function measure() {
    const mine = ++round;
    const next: DayBox[] = [];
    for (const date of host.days()) {
      // The lifted day follows the finger, so it would hide the one under it (and can't be dropped on itself).
      if (date === from) continue;
      host.chip(date)?.measureInWindow((x, y, width, height) => {
        if (mine !== round) return;
        next.push({ date, x, y, width, height });
      });
    }
    boxes = next;
    seen = null;
    host.bounds?.()?.measureInWindow((x, y, width, height) => {
      if (mine === round) seen = { x, y, width, height };
    });
  }

  /** Ends the drag and says what it was. */
  function end(): { from: IsoDate | null; over: IsoDate | null } {
    const was = { from, over };
    from = null;
    panning = false;
    round++;
    boxes = [];
    setOver(null);
    if (was.from !== null) host.onFrom(null);
    return was;
  }

  function cancel() {
    const was = end();
    if (was.from !== null) host.onReturn?.(was.from);
  }

  const inSight = (x: number, y: number) => seen === null || (x >= seen.x && x <= seen.x + seen.width && y >= seen.y && y <= seen.y + seen.height);

  return {
    pickUp: (day: IsoDate) => {
      if (from !== null || !host.canLift(day)) return;
      from = day;
      measure();
      host.onFrom(day);
    },
    /** The chip's press ended. A hold let go without moving never starts the pan, so this ends it. */
    letGo: () => {
      if (from === null) return;
      const mine = from;
      setTimeout(() => {
        if (from === mine && !panning) cancel();
      }, LET_GO_MS);
    },
    /** The page closed or went away: the day goes back, and letting go later does nothing. */
    cancel,
    /** The days changed under the finger (a refresh): checks them again, and measures them where they are now. */
    refresh: () => {
      if (from === null) return;
      if (!host.canLift(from)) return cancel();
      if (over !== null && !host.canDrop(from, over)) setOver(null);
      measure();
    },
    /** The PanResponder's handlers, for the view around all the days. */
    pan: {
      onStartShouldSetPanResponder: () => false,
      // Once a day is picked up, the finger moves the drag (the chip's own press responder lets go).
      onMoveShouldSetPanResponderCapture: () => from !== null,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => {
        panning = true;
      },
      onPanResponderMove: (_e: unknown, g: Finger) => {
        if (from === null) return;
        host.onMove?.(g.dx, g.dy);
        const day = inSight(g.moveX, g.moveY) ? dayAt(g.moveX, g.moveY, boxes) : null;
        setOver(day !== null && host.canDrop(from, day) ? day : null);
      },
      onPanResponderRelease: () => {
        const was = end();
        if (was.from === null) return;
        if (was.over !== null && host.canDrop(was.from, was.over)) host.onDrop(was.from, was.over);
        else host.onReturn?.(was.from);
      },
      onPanResponderTerminate: cancel,
    },
  };
}
