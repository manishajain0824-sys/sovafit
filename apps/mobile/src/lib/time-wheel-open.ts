/**
 * The time box opens its wheel sheet when it takes focus. Closing the sheet makes iOS hand the focus back to the box
 * (it was the first responder before the sheet), which would reopen the sheet: a second tap was needed to close it.
 * A focus that arrives right after the sheet closed is that hand-back, not a tap.
 */
export const TIME_WHEEL_REFOCUS_MS = 700;

export function timeWheelShouldOpen(a: { now: number; open: boolean; closedAt: number | null }): boolean {
  if (a.open) return false;
  return a.closedAt === null || a.now - a.closedAt > TIME_WHEEL_REFOCUS_MS;
}
