// A shared workout as a swipeable gallery (approved drawing v6 + v7, 24 Dec 2026): the sticker card, the Workout Summary,
// then each photo, every page at its own height. The post grows and shrinks with the finger. Pure, so it is unit tested.

/** Room between the page and the dots; card shadows are drawn into it instead of being cut off. */
export const GALLERY_GAP = 10;

export type HeightCurve = { inputRange: number[]; outputRange: number[] };

/**
 * The gallery's height at every scroll offset: a straight line from one page's height to the next, so it follows the
 * finger and is already right when the page lands. Null until every page is measured. (Animated needs two points.)
 */
export function heightCurve(heights: readonly number[], pageWidth: number): HeightCurve | null {
  if (heights.length === 0 || !(pageWidth > 0) || heights.some((h) => !(h > 0))) return null;
  const all = heights.length === 1 ? [heights[0], heights[0]] : heights;
  return { inputRange: all.map((_, i) => i * pageWidth), outputRange: [...all] };
}

/** One page's height replaced; the same array when nothing changed by half a point (no needless redraw). */
export function withPageHeight(heights: readonly number[], index: number, count: number, height: number): readonly number[] {
  const next = Array.from({ length: count }, (_, i) => heights[i] ?? 0);
  if (index < 0 || index >= count || !(height > 0)) return heights;
  if (heights.length === count && Math.abs(next[index] - height) < 0.5) return heights;
  next[index] = height;
  return next;
}

export const seeAllExercises = (n: number): string => (n === 1 ? 'See 1 exercise' : `See all ${n} exercises`);
