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
  sheetPulls,
  sheetReadyToEnter,
  sheetRowsAtTop,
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

// Phone, 28 Dec 2026 (small iPhone, largest text): on d56dfa2a the profile card's rows did not scroll and a swipe down
// on them closed the card. On Fabric iOS a scroll view will not scroll while any view AROUND it is the JS responder
// (RCTScrollViewComponentView _shouldDisableScrollInteraction), and the whole-sheet pull now claims at touch start.
// So the rows get their own pull, on a view INSIDE the scroll view (never around it): it holds the touch against the
// Modal but leaves the native scroll free, and moves the sheet only while the rows are at their top.
describe('scroll inside a whole-sheet pull', () => {
  function rig(top = true) {
    const seen: (number | 'close' | 'back')[] = [];
    let atTop = top;
    const pulls = sheetPulls({ follow: (y) => seen.push(y), close: () => seen.push('close'), settle: () => seen.push('back'), reduceMotion: () => false });
    const rows = pulls.rows(() => atTop);
    // A new touch: the sheet's capture runs first (React Native's responder pass), then the scroll view's touch start
    // if the touch is on the rows (also when the scroll view itself took the touch to stop a glide).
    const touch = (onRows: boolean) => {
      pulls.sheet.onStartShouldSetPanResponderCapture();
      if (onRows) rows.onRowsTouchStart();
    };
    return { sheet: pulls.sheet, rows, seen, touch, setTop: (v: boolean) => (atTop = v) };
  }
  const g = (dx: number, dy: number, vy = 0) => ({ dx, dy, vy });

  it('the rows hold the touch from its start (the Modal would take it) but never block the native scroll', () => {
    const { rows } = rig();
    expect(rows.onStartShouldSetPanResponder()).toBe(true);
    expect(rows.onShouldBlockNativeResponder()).toBe(false);
  });
  it('rows at their top: a pull down follows the finger and a long one closes', () => {
    const { rows, seen, touch } = rig(true);
    touch(true);
    rows.onPanResponderGrant();
    rows.onPanResponderMove(null, g(0, 20));
    rows.onPanResponderMove(null, g(0, SHEET_CLOSE_DRAG + 20));
    rows.onPanResponderRelease(null, g(0, SHEET_CLOSE_DRAG + 20));
    expect(seen).toEqual([20, SHEET_CLOSE_DRAG + 20, 'close']);
  });
  it('rows at their top: a short pull springs back', () => {
    const { rows, seen, touch } = rig(true);
    touch(true);
    rows.onPanResponderGrant();
    rows.onPanResponderMove(null, g(0, 30));
    rows.onPanResponderRelease(null, g(0, 30));
    expect(seen).toEqual([30, 'back']);
  });
  it('rows at their top: a swipe up moves nothing (the rows scroll)', () => {
    const { rows, seen, touch } = rig(true);
    touch(true);
    rows.onPanResponderGrant();
    rows.onPanResponderMove(null, g(0, -60));
    rows.onPanResponderRelease(null, g(0, -60, -1));
    expect(seen).toEqual([]);
  });
  it('rows scrolled down: a pull down never moves the sheet, it scrolls the rows back (no jitter)', () => {
    const { rows, seen, touch } = rig(false);
    touch(true);
    rows.onPanResponderGrant();
    rows.onPanResponderMove(null, g(0, 20));
    rows.onPanResponderMove(null, g(0, 200));
    rows.onPanResponderRelease(null, g(0, 200, 2));
    expect(seen).toEqual([]);
  });
  it('rows that reach their top during the same touch still do not move the sheet: lift and pull again', () => {
    const { rows, seen, touch, setTop } = rig(false);
    touch(true);
    rows.onPanResponderGrant();
    rows.onPanResponderMove(null, g(0, 20));
    setTop(true);
    rows.onPanResponderMove(null, g(0, 150));
    rows.onPanResponderRelease(null, g(0, 150, 2));
    expect(seen).toEqual([]);
    touch(true);
    rows.onPanResponderGrant();
    rows.onPanResponderMove(null, g(0, 150));
    rows.onPanResponderRelease(null, g(0, 150, 2));
    expect(seen).toEqual([150, 'close']);
  });
  it('once the rows start to scroll they take the touch: a pull in progress springs back', () => {
    const { rows, seen, touch } = rig(true);
    touch(true);
    expect(rows.onPanResponderTerminationRequest()).toBe(true);
    rows.onPanResponderGrant();
    rows.onPanResponderMove(null, g(0, 40));
    rows.onPanResponderTerminate();
    expect(seen).toEqual([40, 'back']);
  });
  it('takes a pull down over from a button in the rows only while the rows are at their top', () => {
    const top = rig(true);
    expect(top.rows.onMoveShouldSetPanResponder(null, g(0, 12))).toBe(true);
    expect(top.rows.onMoveShouldSetPanResponder(null, g(0, -12))).toBe(false);
    expect(top.rows.onMoveShouldSetPanResponder(null, g(30, 12))).toBe(false);
    expect(rig(false).rows.onMoveShouldSetPanResponder(null, g(0, 12))).toBe(false);
  });
  it('the sheet never takes over a touch that began on the rows (holding it would stop the scroll)', () => {
    const { sheet, touch } = rig(false);
    touch(true);
    expect(sheet.onMoveShouldSetPanResponder(null, g(0, 40))).toBe(false);
  });
  it('the next touch on the handle or an empty spot is the sheet\'s again: it takes a pull down over from a button there', () => {
    const { sheet, touch } = rig(false);
    touch(true);
    touch(false);
    expect(sheet.onStartShouldSetPanResponderCapture()).toBe(false);
    expect(sheet.onMoveShouldSetPanResponder(null, g(0, 40))).toBe(true);
  });
  it('the grab handle closes whatever the rows show', () => {
    const { sheet, seen, touch } = rig(false);
    touch(false);
    expect(sheet.onStartShouldSetPanResponder()).toBe(true);
    sheet.onPanResponderGrant();
    sheet.onPanResponderMove(null, g(0, SHEET_CLOSE_DRAG + 10));
    sheet.onPanResponderRelease(null, g(0, SHEET_CLOSE_DRAG + 10));
    expect(seen).toEqual([SHEET_CLOSE_DRAG + 10, 'close']);
  });
  it('the rows count as at their top only at the top (a hair of rounding allowed)', () => {
    expect(sheetRowsAtTop(0)).toBe(true);
    expect(sheetRowsAtTop(0.5)).toBe(true);
    expect(sheetRowsAtTop(-3)).toBe(true);
    expect(sheetRowsAtTop(4)).toBe(false);
  });
});
