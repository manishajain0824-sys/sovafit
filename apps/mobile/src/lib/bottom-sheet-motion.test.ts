import { describe, expect, it } from 'vitest';
import {
  SHEET_CLOSE_DRAG,
  SHEET_ENTER_MS,
  SHEET_EXIT_MS,
  claimsSheetDrag,
  sheetBottomPad,
  sheetDragOffset,
  sheetDragRelease,
  sheetMotion,
  sheetPull,
  sheetReadyToEnter,
} from './bottom-sheet-motion';

describe('bottom sheet motion', () => {
  it('slides up in about 220 ms and leaves a little faster (UI rules: 200–250 ms ease-out)', () => {
    expect(SHEET_ENTER_MS).toBe(220);
    expect(SHEET_EXIT_MS).toBeLessThanOrEqual(SHEET_ENTER_MS);
    expect(SHEET_EXIT_MS).toBeGreaterThanOrEqual(150);
  });
  it('slides the sheet and fades the scrim by default', () => {
    expect(sheetMotion(false)).toEqual({ slide: true, fadeSheet: false });
  });
  it('with Reduce Motion only fades: no slide', () => {
    expect(sheetMotion(true)).toEqual({ slide: false, fadeSheet: true });
  });
  it('a floating card (iPad menu popover) only fades', () => {
    expect(sheetMotion(false, true)).toEqual({ slide: false, fadeSheet: true });
  });
});

describe('bottom sheet first open', () => {
  it('waits for the sheet to be measured, so it slides from its own height (no jump part way)', () => {
    expect(sheetReadyToEnter(false, null)).toBe(false);
    expect(sheetReadyToEnter(false, 320)).toBe(true);
  });
  it('a floating card has nothing to measure', () => {
    expect(sheetReadyToEnter(true, null)).toBe(true);
  });
});

describe('bottom sheet drag to dismiss', () => {
  it('claims a downward drag, not a tap, an upward or a sideways one', () => {
    expect(claimsSheetDrag(0, 12)).toBe(true);
    expect(claimsSheetDrag(0, 4)).toBe(false);
    expect(claimsSheetDrag(0, -20)).toBe(false);
    expect(claimsSheetDrag(30, 12)).toBe(false);
  });
  it('follows the finger downward only, and not at all with Reduce Motion', () => {
    expect(sheetDragOffset(40, false)).toBe(40);
    expect(sheetDragOffset(-30, false)).toBe(0);
    expect(sheetDragOffset(40, true)).toBe(0);
  });
  it('closes past the drag distance or on a fast flick down, else springs back', () => {
    expect(sheetDragRelease(SHEET_CLOSE_DRAG + 1, 0)).toBe('close');
    expect(sheetDragRelease(30, 1.5)).toBe('close');
    expect(sheetDragRelease(30, 0.2)).toBe('stay');
    expect(sheetDragRelease(-200, -2)).toBe('stay');
  });
});

describe('bottom sheet bottom padding', () => {
  it('is the home-indicator inset plus any extra gap', () => {
    expect(sheetBottomPad(34)).toBe(34);
    expect(sheetBottomPad(34, { extra: 16 })).toBe(50);
  });
  it('never drops below the minimum (phones without a home indicator)', () => {
    expect(sheetBottomPad(0, { min: 16 })).toBe(16);
    expect(sheetBottomPad(34, { min: 16 })).toBe(34);
    expect(sheetBottomPad(0, { min: 24, extra: 8 })).toBe(24);
  });
  it('treats a negative inset as none', () => {
    expect(sheetBottomPad(-5)).toBe(0);
  });
});

// The pull, as the sheet's PanResponder runs it. React Native's Modal takes every touch nobody inside it claims at
// touch START, and after that no view inside the Modal is asked again on move: a pull that only claimed on move was
// never asked at all when it began on the grab bar or an empty spot (phone, 28 Dec 2026: the handle pull did nothing).
describe('the pull on a bottom sheet', () => {
  function rig(reduceMotion = false) {
    const seen: (number | 'close' | 'back')[] = [];
    const pull = sheetPull({ follow: (y) => seen.push(y), close: () => seen.push('close'), settle: () => seen.push('back'), reduceMotion: () => reduceMotion });
    return { pull, seen };
  }
  const g = (dx: number, dy: number, vy = 0) => ({ dx, dy, vy });

  it('claims the touch at its start, so the Modal does not take it away', () => {
    expect(rig().pull.onStartShouldSetPanResponder()).toBe(true);
  });
  it('still takes a downward drag over from a row that claimed the start (whole-sheet pull)', () => {
    const { pull } = rig();
    expect(pull.onMoveShouldSetPanResponder(null, g(0, 12))).toBe(true);
    expect(pull.onMoveShouldSetPanResponder(null, g(0, 4))).toBe(false);
    expect(pull.onMoveShouldSetPanResponder(null, g(30, 12))).toBe(false);
    expect(pull.onMoveShouldSetPanResponder(null, g(0, -20))).toBe(false);
  });
  it('a plain tap on the handle does nothing: no move, no close', () => {
    const { pull, seen } = rig();
    pull.onPanResponderGrant();
    pull.onPanResponderRelease(null, g(0, 0));
    expect(seen).toEqual([]);
  });
  it('a small wobble or a sideways move does not drag the sheet', () => {
    const { pull, seen } = rig();
    pull.onPanResponderGrant();
    pull.onPanResponderMove(null, g(0, 5));
    pull.onPanResponderMove(null, g(40, 12));
    pull.onPanResponderMove(null, g(0, -30));
    pull.onPanResponderRelease(null, g(40, 12));
    expect(seen).toEqual([]);
  });
  it('a sideways move that is released far down still does not close (it never became a pull)', () => {
    const { pull, seen } = rig();
    pull.onPanResponderGrant();
    pull.onPanResponderMove(null, g(200, 100));
    pull.onPanResponderRelease(null, g(200, 100, 2));
    expect(seen).toEqual([]);
  });
  it('a long pull follows the finger and closes', () => {
    const { pull, seen } = rig();
    pull.onPanResponderGrant();
    pull.onPanResponderMove(null, g(0, 20));
    pull.onPanResponderMove(null, g(2, SHEET_CLOSE_DRAG + 30));
    pull.onPanResponderRelease(null, g(2, SHEET_CLOSE_DRAG + 30));
    expect(seen).toEqual([20, SHEET_CLOSE_DRAG + 30, 'close']);
  });
  it('once it is a pull it keeps following, also back up and sideways, and never above its place', () => {
    const { pull, seen } = rig();
    pull.onPanResponderGrant();
    pull.onPanResponderMove(null, g(0, 40));
    pull.onPanResponderMove(null, g(60, 30));
    pull.onPanResponderMove(null, g(60, -10));
    expect(seen).toEqual([40, 30, 0]);
  });
  it('a short pull springs back', () => {
    const { pull, seen } = rig();
    pull.onPanResponderGrant();
    pull.onPanResponderMove(null, g(0, 30));
    pull.onPanResponderRelease(null, g(0, 30));
    expect(seen).toEqual([30, 'back']);
  });
  it('a quick flick down closes', () => {
    const { pull, seen } = rig();
    pull.onPanResponderGrant();
    pull.onPanResponderMove(null, g(0, 25));
    pull.onPanResponderRelease(null, g(0, 25, 1.5));
    expect(seen).toEqual([25, 'close']);
  });
  it('lets another view take the touch mid-pull, and then springs back: never left half open', () => {
    const { pull, seen } = rig();
    expect(pull.onPanResponderTerminationRequest()).toBe(true);
    pull.onPanResponderGrant();
    pull.onPanResponderMove(null, g(0, 60));
    pull.onPanResponderTerminate();
    expect(seen).toEqual([60, 'back']);
    // And the next touch starts clean: a tap after it does nothing.
    pull.onPanResponderGrant();
    pull.onPanResponderRelease(null, g(0, 0));
    expect(seen).toEqual([60, 'back']);
  });
  it('a touch taken away before it became a pull changes nothing', () => {
    const { pull, seen } = rig();
    pull.onPanResponderGrant();
    pull.onPanResponderMove(null, g(0, 3));
    pull.onPanResponderTerminate();
    expect(seen).toEqual([]);
  });
  it('with Reduce Motion the sheet does not follow; a long pull still closes, a short one changes nothing visible', () => {
    const long = rig(true);
    long.pull.onPanResponderGrant();
    long.pull.onPanResponderMove(null, g(0, 120));
    long.pull.onPanResponderRelease(null, g(0, 120));
    expect(long.seen).toEqual([0, 'close']);
    const short = rig(true);
    short.pull.onPanResponderGrant();
    short.pull.onPanResponderMove(null, g(0, 30));
    short.pull.onPanResponderRelease(null, g(0, 30));
    expect(short.seen).toEqual([0, 'back']);
  });
});
