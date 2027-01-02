/** The trail card's picture band, as a share of its width (TrailCard in app/(app)/year-recap.tsx). */
export const TRAIL_CARD_PICTURE = 0.6;

/**
 * The widest the trail card can be and still fit `available` points of height. Only its picture band grows with the
 * width; the words and numbers keep their size, so those are taken from the last measured size. Never narrower than
 * `minWidth`: with very large text the card scrolls instead.
 */
export function fitCardWidth(input: { maxWidth: number; minWidth: number; available: number; measured: { width: number; height: number } | null }): number {
  const { maxWidth, minWidth, available, measured } = input;
  if (!measured || available <= 0 || measured.height <= available) return maxWidth;
  const words = measured.height - measured.width * TRAIL_CARD_PICTURE;
  const w = Math.floor((available - words) / TRAIL_CARD_PICTURE);
  return Math.max(minWidth, Math.min(maxWidth, w));
}
