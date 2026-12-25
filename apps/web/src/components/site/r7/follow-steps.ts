// The "Follow one client" steps: the pure part (keys, labels, swipe). The component only wires events to these.

/** Pixels before a drag counts as a swipe (and before it may take over from page scroll). */
export const DRAG_START = 6;

/** Arrow keys wrap round; Home and End jump to the ends. Any other key: null. */
export function keyTarget(key: string, current: number, count: number): number | null {
  if (key === 'ArrowRight') return (current + 1) % count;
  if (key === 'ArrowLeft') return (current + count - 1) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

export function nextLabel(current: number, names: readonly string[]): string {
  const next = names[current + 1];
  return next === undefined ? 'Start again' : `Next: ${next}`;
}

/** Next goes forward; on the last step the button is Start again: back to the first step with the ticks cleared. */
export function nextAction(current: number, count: number): { step: number; reset: boolean } {
  return current >= count - 1 ? { step: 0, reset: true } : { step: current + 1, reset: false };
}

/** A drag becomes a swipe once it is a few pixels long and more sideways than up or down. Otherwise the page scrolls. */
export function isHorizontalDrag(dx: number, dy: number): boolean {
  return Math.abs(dx) >= DRAG_START && Math.abs(dx) >= Math.abs(dy);
}

/** Where the strip sits while dragging: with the finger, pulling back (a quarter) past the first and last step. */
export function dragOffset(dx: number, current: number, count: number): number {
  return (current === 0 && dx > 0) || (current === count - 1 && dx < 0) ? dx * 0.25 : dx;
}

/** The step to settle on when the finger lifts: past 28% of the width, or a quick flick over 20 px; else stay. */
export function settleStep(a: {
  dx: number;
  width: number;
  elapsedMs: number;
  current: number;
  count: number;
  cancelled?: boolean;
}): number {
  if (a.cancelled) return a.current;
  const speed = Math.abs(a.dx) / Math.max(1, a.elapsedMs);
  const moves = Math.abs(a.dx) > a.width * 0.28 || (speed > 0.2 && Math.abs(a.dx) > 20);
  if (!moves) return a.current;
  return Math.min(a.count - 1, Math.max(0, a.current + (a.dx < 0 ? 1 : -1)));
}
