// Logger v2's step transition (owner, 1 Dec 2026: "isn't smooth"; the mock-up's anim-r / anim-l, made pager-like):
// the old step slides out while the new one slides in, side by side, by direction, with no fade; about 240 ms,
// ease-out; a swipe that already moved the step finishes from where the finger left it. Reduce Motion: a short
// cross-fade, no movement. Pure, so tested; the page draws it with the native driver.

/** A full move (Next / Prev, or a swipe let go at the start). */
export const STEP_MS = 240;
/** The shortest finishing move after a long swipe. */
export const STEP_MIN_MS = 120;
/** Reduce Motion: the cross-fade. */
export const FADE_MS = 180;
/** At an end (no step that way) the body only gives a little. */
export const EDGE_RESISTANCE = 0.25;

/** How far along the move already is when it starts: the finger's distance over the body's width (0 for a button). */
export function startProgress(dx: number, width: number): number {
  if (width <= 0) return 0;
  return Math.min(0.9, Math.max(0, Math.abs(dx) / width));
}

/** How long the rest of the move takes: the full move scaled by what is left, never under STEP_MIN_MS. */
export function transitionMs(progress: number, reduceMotion: boolean): number {
  if (reduceMotion) return FADE_MS;
  return Math.max(STEP_MIN_MS, Math.round(STEP_MS * (1 - progress)));
}

/** Where the body sits under the finger: with it, or only a little at an end (no step that way). */
export function dragOffset(dx: number, hasPrev: boolean, hasNext: boolean): number {
  if (dx > 0 && !hasPrev) return dx * EDGE_RESISTANCE;
  if (dx < 0 && !hasNext) return dx * EDGE_RESISTANCE;
  return dx;
}

/**
 * Where each step sits at a point of the move (0 = start, 1 = done), for `dir` 1 (next: old leaves to the left, new
 * comes from the right) or -1. The two always touch: no gap, no overlap.
 */
export function stepOffsets(progress: number, dir: 1 | -1, width: number): { old: number; next: number } {
  return { old: -dir * width * progress, next: dir * width * (1 - progress) };
}
