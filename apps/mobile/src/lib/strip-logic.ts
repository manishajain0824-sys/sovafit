// Logger v2's exercise strip (behind LOGGER_V2_ENABLED): its first width and where its pager sits. Pure, so tested.

/**
 * The strip's width before it has measured itself: the window, capped to the logger's column. The strip draws at once
 * on the first open (the Fable device review found it blank until a layout pass reported a width); onLayout corrects it.
 */
export function stripStartWidth(windowWidth: number, columnMaxWidth: number): number {
  return Math.max(0, Math.min(windowWidth, columnMaxWidth));
}

/** The pager's offset for the current exercise: one page in when a previous page sits before it. */
export function stripOffset(width: number, hasPrev: boolean): number {
  return hasPrev ? width : 0;
}

/** Which way a swipe landed: -1 (previous), 1 (next) or 0 (back on the current one, or too little to tell). */
export function stripLanding(offsetX: number, width: number, hasPrev: boolean, hasNext: boolean): -1 | 0 | 1 {
  if (width <= 0) return 0;
  const at = hasPrev ? 1 : 0;
  const i = Math.round(offsetX / width);
  if (i < at && hasPrev) return -1;
  if (i > at && hasNext) return 1;
  return 0;
}
