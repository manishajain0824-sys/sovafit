/** A touch's start or end: where (CSS px) and when (ms). */
export type TouchPoint = { x: number; y: number; t: number };

/** How far a finger must travel sideways, and how fast, to turn the page (about a third of a phone's width). */
const MIN_DX = 70;
const MAX_MS = 800;
/** Sideways must clearly win over up/down: anything steeper is a scroll. */
const RATIO = 2;

/**
 * The live logger's swipe between exercises (#44): left for the next one, right for the previous one, or null for a
 * tap, a scroll (mostly up/down, or diagonal) or a slow drag.
 */
export function swipeDirection(start: TouchPoint, end: TouchPoint): 'next' | 'prev' | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < MIN_DX || Math.abs(dx) < RATIO * Math.abs(dy) || end.t - start.t > MAX_MS) return null;
  return dx < 0 ? 'next' : 'prev';
}

/** One element from the touch's target up to the swipe area (from the DOM, so this stays a pure function). */
export type SwipePathElement = { tag: string; editable: boolean; scrollsX: boolean; noSwipe: boolean };

/**
 * A swipe that starts in a text box (moving the caret, selecting), a sideways-scrolling area (a wide superset grid) or
 * a part marked data-no-swipe is left to it.
 */
export function swipeBlockedBy(path: readonly SwipePathElement[]): boolean {
  return path.some((e) => e.tag === 'INPUT' || e.tag === 'TEXTAREA' || e.tag === 'SELECT' || e.editable || e.scrollsX || e.noSwipe);
}

/** The path from a touch's target up to (not including) the swipe area, read from the DOM. */
export function swipePath(target: EventTarget | null, area: HTMLElement): SwipePathElement[] {
  const out: SwipePathElement[] = [];
  for (let n = target instanceof Element ? target : null; n && n !== area; n = n.parentElement) {
    const html = n instanceof HTMLElement ? n : null;
    const overflowX = html ? getComputedStyle(html).overflowX : 'visible';
    out.push({
      tag: n.tagName,
      editable: html?.isContentEditable ?? false,
      scrollsX: (overflowX === 'auto' || overflowX === 'scroll') && n.scrollWidth > n.clientWidth,
      noSwipe: html?.dataset.noSwipe !== undefined,
    });
  }
  return out;
}
