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

/** Room under the sheet's content: the home-indicator inset plus `extra`, never less than `min`. */
export function sheetBottomPad(inset: number, { min = 0, extra = 0 }: { min?: number; extra?: number } = {}): number {
  return Math.max(Math.max(0, inset) + extra, min);
}
