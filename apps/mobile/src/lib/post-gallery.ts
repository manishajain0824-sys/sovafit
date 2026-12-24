// A shared workout as a swipeable gallery (approved drawing v6 + v7, 24 Dec 2026): the sticker card, the Workout Summary,
// then each photo, every page at its own height. The post grows and shrinks with the finger. Pure, so it is unit tested.

import { summaryOnly, type CommunityCard, type shareSummaryView } from '@caltracker/shared';

/** Room between the page and the dots. */
export const GALLERY_GAP = 10;
/** Room drawn below a page for its card shadow (it reaches 26 pt), so it fades out behind the dots and is never cut. */
export const SHADOW_ROOM = 28;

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

/**
 * The room below the page at every scroll offset: the shadow's while a page is at rest, just the gap as soon as it moves,
 * so the next page (a taller photo) never slides past behind the dots.
 */
export function roomCurve(count: number, pageWidth: number): HeightCurve {
  if (count < 2) return { inputRange: [0, pageWidth], outputRange: [SHADOW_ROOM, SHADOW_ROOM] };
  const near = Math.round(pageWidth * 0.06);
  const points: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const x = i * pageWidth;
    if (i > 0) points.push([x - near, GALLERY_GAP]);
    points.push([x, SHADOW_ROOM]);
    if (i < count - 1) points.push([x + near, GALLERY_GAP]);
  }
  return { inputRange: points.map((p) => p[0]), outputRange: points.map((p) => p[1]) };
}

/** One page's height replaced; the same array when nothing changed by half a point (no needless redraw). */
export function withPageHeight(heights: readonly number[], index: number, count: number, height: number): readonly number[] {
  const next = Array.from({ length: count }, (_, i) => heights[i] ?? 0);
  if (index < 0 || index >= count || !(height > 0)) return heights;
  if (heights.length === count && Math.abs(next[index] - height) < 0.5) return heights;
  next[index] = height;
  return next;
}

type WorkoutCard = Extract<CommunityCard, { kind: 'workout' }>;
/**
 * A shared workout keeps its white card on its own page too (drawing v7): the "•••" sits beside the author, and Comment
 * is in the card. Every other post opens without a card, with the "•••" at the top of the page.
 */
export const opensInCard = (post: { card: CommunityCard | null }): boolean => post.card?.kind === 'workout';

type SummaryView = Pick<ReturnType<typeof shareSummaryView>, 'hero' | 'stats' | 'compare' | 'rows'>;
export type GalleryPlan = {
  /** The pages in order; `photo` is the photo's place in the post. */
  pages: ({ kind: 'card' } | { kind: 'summary' } | { kind: 'photo'; photo: number })[];
  /** The "See all" row on the summary page (it opens the post). */
  seeAll: boolean;
  /** The full exercise list under the dots. */
  list: boolean;
};

/**
 * Which pages a shared workout has, in the approved order: the sticker card, the Workout Summary, then every photo.
 * `view` is null for a card posted before cards carried a summary. In the feed the exercises are a row; on the post's own
 * page they are the list below.
 */
export function galleryPlan(card: WorkoutCard, view: SummaryView | null, photos: number, inFeed: boolean): GalleryPlan {
  const pages: GalleryPlan['pages'] = [];
  const hasRows = !!view && view.rows.length > 0;
  if (!summaryOnly(card)) pages.push({ kind: 'card' });
  // A summary with only exercises has nothing to show on the post page, where they are in the list below.
  if (view && (view.hero || view.stats || view.compare || (hasRows && inFeed))) pages.push({ kind: 'summary' });
  for (let photo = 0; photo < photos; photo++) pages.push({ kind: 'photo', photo });
  return { pages, seeAll: hasRows && inFeed, list: hasRows && !inFeed };
}

/**
 * A long workout's stored list was cut to fit the card: fewer rows can be drawn than the summary counted. The only place
 * that decides this. Compare the drawn rows, not the stored list: the list also holds exercises with no measurable result,
 * which neither the rows nor `total` count, so a cut list with some of those would look whole.
 */
export const listWasCut = (rows: number, summary: Pick<NonNullable<WorkoutCard['summary']>, 'total'> | null | undefined): boolean => rows < (summary?.total ?? 0);

/** The row's words: a cut list is never called "all" and gets no number (MJ, 24 Dec 2026). */
export const seeAllExercises = (n: number, cut: boolean): string => (cut ? 'See exercises' : n === 1 ? 'See 1 exercise' : `See all ${n} exercises`);
