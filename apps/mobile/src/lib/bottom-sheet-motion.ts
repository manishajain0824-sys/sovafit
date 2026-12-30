/**
 * Pure rules for the shared BottomSheet shell (components/ui/bottom-sheet.tsx): how it moves in and out, when a drag
 * closes it, and how much room it leaves above the home indicator. Units: ms, points and points/ms (RN gestures).
 */

/** The sheet slides up in this long (UI rules: sheets slide ~200–250 ms ease-out). */
export const SHEET_ENTER_MS = 220;
/** And leaves a little faster. */
export const SHEET_EXIT_MS = 180;
/** A drag down past this closes the sheet (the profile card's distance). */
export const SHEET_CLOSE_DRAG = 90;
/** Or a flick down at least this fast. */
export const SHEET_CLOSE_VELOCITY = 1.2;
const CLAIM_SLOP = 8;

/**
 * What moves. The scrim always fades in place (it never slides). The sheet slides up, except with Reduce Motion or as a
 * floating card (the iPad menu popover), where it fades with the scrim.
 */
export function sheetMotion(reduceMotion: boolean, floating = false): { slide: boolean; fadeSheet: boolean } {
  const slide = !reduceMotion && !floating;
  return { slide, fadeSheet: !slide };
}

/**
 * Whether the sheet may start to slide in: only once its height is measured, so it slides up from just below the
 * screen edge (from a guessed height it jumped part way on the first open). A floating card has nothing to measure.
 */
export function sheetReadyToEnter(floating: boolean, measuredHeight: number | null): boolean {
  return floating || measuredHeight !== null;
}

/** Whether the sheet takes over a touch: a mostly-downward drag, not a tap, an upward scroll or a sideways swipe. */
export function claimsSheetDrag(dx: number, dy: number): boolean {
  return dy > CLAIM_SLOP && Math.abs(dy) > Math.abs(dx);
}

/** How far the sheet follows the finger: down only, and not at all with Reduce Motion (a long drag still closes it). */
export function sheetDragOffset(dy: number, reduceMotion: boolean): number {
  return reduceMotion ? 0 : Math.max(0, dy);
}

export function sheetDragRelease(dy: number, vy: number): 'close' | 'stay' {
  return dy > SHEET_CLOSE_DRAG || vy > SHEET_CLOSE_VELOCITY ? 'close' : 'stay';
}

/** What a pull reads from the gesture (React Native's PanResponder gesture state). */
export interface SheetPullGesture {
  dx: number;
  dy: number;
  vy: number;
}

/** What the pull does to the sheet: follow the finger, close it, or put it back in its place. */
export interface SheetPullDeps {
  follow: (offset: number) => void;
  close: () => void;
  settle: () => void;
  reduceMotion: () => boolean;
}

/**
 * The pull-down-to-close gesture, as the callbacks of the sheet's PanResponder.
 *
 * It claims the touch at its START. React Native's Modal takes every touch that nothing inside it claims at touch
 * start, and from then on no view inside the Modal is asked again on move; a pull that only claimed on move was never
 * asked when it began on the grab bar or an empty spot, so the handle did nothing. Rows and buttons are deeper than the
 * sheet and are asked first, so they keep their taps; the sheet only gets the touches the Modal would have swallowed.
 *
 * Because it now holds touches that are not pulls (a tap on the handle, a sideways move), the sheet moves only once
 * the touch has become a downward drag; a touch that never did changes nothing. Another view may take the touch away
 * at any time (a list starting to scroll): the sheet then goes back to its place.
 */
export function sheetPull(deps: SheetPullDeps) {
  return sheetPulls(deps).sheet;
}

/**
 * The whole-sheet pull with scrolling rows inside it: `sheet` for the sheet itself, `rows(atTop)` for a view INSIDE each
 * scroll view (components/ui/bottom-sheet.tsx SheetScrollView).
 *
 * Why two: on Fabric iOS a scroll view does not scroll while any view around it is the JS responder
 * (RCTScrollViewComponentView `_shouldDisableScrollInteraction`; the PanResponder's onShouldBlockNativeResponder is not
 * passed on there). A sheet holding the touch from its start therefore froze its own rows (phone, 28 Dec 2026). The
 * rows' view is inside the scroll view, so holding the touch there keeps it from the Modal and leaves the scroll free.
 *
 * The rule: a touch that starts on the rows scrolls them while there is more to see; it moves the sheet only when the
 * rows were at their top as it began and it is a pull down. Once the rows start to scroll they take the touch (the
 * scroll view asks for it) and a pull in progress springs back. The sheet never takes over a touch that began on the
 * rows (that would freeze them again); every other touch, the grab bar's included, is the whole-sheet pull as before.
 */
export function sheetPulls(deps: SheetPullDeps) {
  let startedOnRows = false;
  const sheet = {
    // Every new touch starts as the sheet's; the rows mark theirs just after (onRowsTouchStart).
    onStartShouldSetPanResponderCapture: () => {
      startedOnRows = false;
      return false;
    },
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_e: unknown, g: SheetPullGesture) => !startedOnRows && claimsSheetDrag(g.dx, g.dy),
    ...pullMoves(deps, (g) => claimsSheetDrag(g.dx, g.dy)),
  };
  const rows = (atTop: () => boolean) => {
    let fromTop = false;
    const moves = pullMoves(deps, (g) => fromTop && atTop() && claimsSheetDrag(g.dx, g.dy));
    return {
      /**
       * The scroll view's onTouchStart. It runs after the sheet's capture of the same touch, and also when the scroll
       * view itself takes the touch at its start (one that stops the rows mid-glide), where the rows' view is not asked.
       */
      onRowsTouchStart: () => {
        startedOnRows = true;
      },
      onStartShouldSetPanResponder: () => true,
      // A pull down that began on a button in the rows: theirs while the rows are at their top.
      onMoveShouldSetPanResponder: (_e: unknown, g: SheetPullGesture) => atTop() && claimsSheetDrag(g.dx, g.dy),
      // Android: blocking would stop the scroll view from taking the touch. iOS (Fabric) does not read it.
      onShouldBlockNativeResponder: () => false,
      ...moves,
      onPanResponderGrant: () => {
        fromTop = atTop();
        moves.onPanResponderGrant();
      },
    };
  };
  return { sheet, rows };
}

/** The rows are at their top (iOS can report a hair of rounding there). */
export function sheetRowsAtTop(offsetY: number): boolean {
  return offsetY <= 1;
}

/** Follow, close or put back: the part of a pull after it holds the touch. `mayStart` says when a touch becomes a pull. */
function pullMoves({ follow, close, settle, reduceMotion }: SheetPullDeps, mayStart: (g: SheetPullGesture) => boolean) {
  let pulling = false;
  return {
    onPanResponderGrant: () => {
      pulling = false;
    },
    onPanResponderMove: (_e: unknown, g: SheetPullGesture) => {
      if (!pulling && !mayStart(g)) return;
      pulling = true;
      follow(sheetDragOffset(g.dy, reduceMotion()));
    },
    onPanResponderRelease: (_e: unknown, g: SheetPullGesture) => {
      if (!pulling) return;
      pulling = false;
      if (sheetDragRelease(g.dy, g.vy) === 'close') close();
      else settle();
    },
    onPanResponderTerminationRequest: () => true,
    onPanResponderTerminate: () => {
      if (!pulling) return;
      pulling = false;
      settle();
    },
  };
}

/** Room under the sheet's content: the home-indicator inset plus `extra`, never less than `min`. */
export function sheetBottomPad(inset: number, { min = 0, extra = 0 }: { min?: number; extra?: number } = {}): number {
  return Math.max(Math.max(0, inset) + extra, min);
}
