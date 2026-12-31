/**
 * Android with 3-button navigation: swipe in from the left edge to go back (owner, 31 Dec 2026). Gesture navigation
 * already does this in the system, and the iPhone has its own swipe. Plain React Native (no native module), so it
 * ships over the air.
 */

/** The finger, as React Native's PanResponder reports it. */
export interface EdgeGesture {
  moveX: number;
  dx: number;
  dy: number;
  vx: number;
  numberActiveTouches: number;
}

/** A button navigation bar is 48 dp tall; the gesture handle is 32 dp or less. There is no API that says which. */
export const isButtonNavigation = (bottomInset: number): boolean => bottomInset >= 40;

const EDGE = 24;
const SLOP = 12;

/** A drag that began at the left edge and is clearly heading right. */
export const claimsEdgeBack = ({ moveX, dx, dy, numberActiveTouches }: EdgeGesture): boolean =>
  numberActiveTouches === 1 && moveX - dx <= EDGE && dx > SLOP && dx > Math.abs(dy) * 2;

/** Pulled far enough, or flicked. */
export const sendsBack = ({ dx, dy, vx }: EdgeGesture): boolean => dx > Math.abs(dy) && (dx >= 72 || (dx >= 32 && vx >= 0.5));

export function edgeBackHandlers(on: { bottomInset: () => number; canGoBack: () => boolean; sheetOpen: () => boolean; back: () => void }) {
  return {
    // A Modal is still below the app's view in React, so its touches reach here: none while one is up.
    // Bubble phase only: a row swipe, swipe to reply or a drag inside the screen claims the finger first.
    onMoveShouldSetPanResponder: (_e: unknown, g: EdgeGesture) => isButtonNavigation(on.bottomInset()) && claimsEdgeBack(g) && !on.sheetOpen() && on.canGoBack(),
    // A sideways or up-and-down scroller takes over when it starts (the logger's exercise pages), and nothing happens.
    onShouldBlockNativeResponder: () => false,
    onPanResponderTerminationRequest: () => true,
    onPanResponderRelease: (_e: unknown, g: EdgeGesture) => {
      if (sendsBack(g)) on.back();
    },
  };
}
