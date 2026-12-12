/** The shape of a post's photo gallery: the frame follows the first photo, kept between 4:5 portrait and 1.91:1 landscape. */
export const CAROUSEL_MIN_RATIO = 4 / 5;
export const CAROUSEL_MAX_RATIO = 1.91;

/** Frame size for a carousel `width` wide, from the first photo's size (unknown size gives a square). */
export function carouselFrame(first: { width: number; height: number } | null | undefined, width: number): { width: number; height: number } {
  const w = Math.max(1, Math.round(width));
  const ok = first && Number.isFinite(first.width) && Number.isFinite(first.height) && first.width > 0 && first.height > 0;
  const ratio = ok ? Math.min(CAROUSEL_MAX_RATIO, Math.max(CAROUSEL_MIN_RATIO, first.width / first.height)) : 1;
  return { width: w, height: Math.max(1, Math.round(w / ratio)) };
}

/** The page a horizontal scroll offset is on, kept inside 0..count-1. */
export function carouselPage(offsetX: number, pageWidth: number, count: number): number {
  if (count <= 0 || !(pageWidth > 0) || !Number.isFinite(offsetX)) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(offsetX / pageWidth)));
}

/**
 * Frame for a gallery that may start with a card page. The frame is as tall as the tallest photo's own frame (so a tall
 * photo is never squashed by a short first page), and at least as tall as the card (`cardHeight`, 0 when none), so
 * nothing is cropped. With no card and one photo first this equals `carouselFrame` of the first photo when it is tallest.
 */
export function galleryFrame(
  images: { width: number; height: number }[],
  width: number,
  cardHeight = 0,
  hasCard = false,
): { width: number; height: number } {
  const frames = images.map((img) => carouselFrame(img, width));
  // Before the card is measured, a card page gets a typical card height so the frame does not jump on first layout.
  const card = hasCard ? Math.max((Math.ceil(cardHeight) || 0) + CARD_PAGE_PAD, CARD_MIN_HEIGHT) : 0;
  const h = Math.max(1, card, ...frames.map((f) => f.height));
  return { width: Math.max(1, Math.round(width)), height: images.length === 0 && !card ? Math.max(1, Math.round(width)) : h };
}

/** Room kept under the card on its page, for the "1/3" pill (bottom-right), so the pill never covers the card's text. */
export const CARD_PAGE_PAD = 28;

/** A feed sticker card is about 250 pt tall; the frame never starts shorter than this when a card page is present. */
export const CARD_MIN_HEIGHT = 240;

/** Pages in a post's gallery: the card (if any) plus its photos. */
export const galleryPageCount = (hasCard: boolean, photos: number): number => photos + (hasCard ? 1 : 0);

/** A swipeable gallery is shown for 2 or more pages with at least one photo; a card alone or one photo alone is not swiped. */
export const galleryIsCarousel = (hasCard: boolean, photos: number): boolean => photos > 0 && galleryPageCount(hasCard, photos) > 1;

/** Where the "1/3" pill sits: bottom-right on the card page (top-right holds the LANDMARK badge), top-right on photos. */
export const counterOnCardPage = (hasCard: boolean, page: number): boolean => hasCard && page === 0;

/** The info sheet is open only after a tap on the "i" and closes on any dismissal. */
export const infoSheetNext = (open: boolean, action: 'open' | 'dismiss'): boolean => (action === 'open' ? true : action === 'dismiss' ? false : open);
