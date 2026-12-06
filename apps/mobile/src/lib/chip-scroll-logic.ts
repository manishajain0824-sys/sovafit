// The old log sheet's chip row (log-metric-sheet-legacy.tsx). Delete it with that sheet once CLIENT_METRICS_EVERYONE is true.
/** Where a chip sits in a sideways-scrolling row, and how much of the row shows. All in the row's own points. */
export interface ChipScrollInput {
  /** The chip's left edge inside the scroll content. */
  chipX: number;
  chipWidth: number;
  /** Visible width of the horizontal ScrollView. */
  viewportWidth: number;
  /** Full width of the row's content. */
  contentWidth: number;
  /** Current horizontal scroll offset. */
  offset: number;
}

/**
 * The scroll offset that brings the selected chip into view, centred where the row allows it, clamped to
 * [0, content − viewport]. `null` means leave the row where it is: the chip is already fully visible, nothing has
 * been measured yet, or the row can't move any closer.
 */
export function chipScrollTarget({ chipX, chipWidth, viewportWidth, contentWidth, offset }: ChipScrollInput): number | null {
  if (viewportWidth <= 0 || chipWidth <= 0) return null;
  const chipEnd = chipX + chipWidth;
  if (chipX >= offset && chipEnd <= offset + viewportWidth) return null;
  const max = Math.max(0, contentWidth - viewportWidth);
  const centred = chipX + chipWidth / 2 - viewportWidth / 2;
  const target = Math.min(max, Math.max(0, centred));
  return target === offset ? null : target;
}
