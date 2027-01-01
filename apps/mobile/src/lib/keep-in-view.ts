/**
 * How far to scroll so a box (its `top` and `bottom` in the scroll content) sits above the keyboard, with a small gap.
 * Only as far as needed, and never so far that the box's top leaves the view. 0 until the view's height is known.
 */
export function scrollToShow({ top, bottom, viewport, keyboard, gap = 12 }: { top: number; bottom: number; viewport: number; keyboard: number; gap?: number }): number {
  if (viewport <= 0) return 0;
  const needed = bottom + gap - (viewport - keyboard);
  return Math.max(0, Math.min(needed, top - gap));
}
