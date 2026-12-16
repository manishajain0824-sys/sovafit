/** Pure rules for swiping an Undo bar away (sideways either way, or down). Units: points and points/ms (RN gesture). */
export const DISMISS_DISTANCE = 96;
export const DISMISS_DOWN = 40;
export const DISMISS_VELOCITY = 0.6;
/** A short flick still counts, but only past this much travel. */
const FLICK_MIN = 24;
const CLAIM_SLOP = 10;

export type Drag = { dx: number; dy: number; vx: number; vy: number };

export function dismissDecision({ dx, dy, vx, vy }: Drag): 'dismiss' | 'stay' {
  if (Math.abs(dx) >= Math.abs(dy)) {
    if (Math.abs(dx) >= DISMISS_DISTANCE) return 'dismiss';
    if (Math.abs(dx) >= FLICK_MIN && Math.abs(vx) >= DISMISS_VELOCITY && Math.sign(vx) === Math.sign(dx)) return 'dismiss';
    return 'stay';
  }
  if (dy >= DISMISS_DOWN) return 'dismiss';
  if (dy >= FLICK_MIN && vy >= DISMISS_VELOCITY) return 'dismiss';
  return 'stay';
}

/** Whether the bar takes over a touch (not a tap on Undo, and not an upward scroll). */
export function claimsSwipe(dx: number, dy: number): boolean {
  if (dy < 0 && Math.abs(dy) > Math.abs(dx)) return false;
  return Math.abs(dx) > CLAIM_SLOP || dy > CLAIM_SLOP;
}

/** Where the bar follows the finger: free sideways, down only. */
export function clampDrag(dx: number, dy: number): { x: number; y: number } {
  return { x: dx, y: Math.max(0, dy) };
}
