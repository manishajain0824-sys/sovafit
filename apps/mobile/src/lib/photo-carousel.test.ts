import { describe, expect, it } from 'vitest';
import { carouselFrame, carouselPage, galleryFrame, galleryIsCarousel, galleryPageCount, counterOnCardPage, infoSheetNext, CARD_MIN_HEIGHT, CARD_PAGE_PAD } from './photo-carousel';

describe('carouselFrame', () => {
  it('follows the first photo inside the range', () => {
    expect(carouselFrame({ width: 1600, height: 1200 }, 300)).toEqual({ width: 300, height: 225 });
    expect(carouselFrame({ width: 1000, height: 1000 }, 300)).toEqual({ width: 300, height: 300 });
  });
  it('clamps tall photos to 4:5 and wide ones to 1.91:1', () => {
    expect(carouselFrame({ width: 900, height: 1600 }, 300)).toEqual({ width: 300, height: 375 });
    expect(carouselFrame({ width: 3000, height: 600 }, 382)).toEqual({ width: 382, height: 200 });
  });
  it('uses a square for an unknown or broken size', () => {
    expect(carouselFrame(null, 200)).toEqual({ width: 200, height: 200 });
    expect(carouselFrame({ width: 0, height: 10 }, 200)).toEqual({ width: 200, height: 200 });
    expect(carouselFrame({ width: NaN, height: 10 }, 200)).toEqual({ width: 200, height: 200 });
  });
});

describe('carouselPage', () => {
  it('rounds to the nearest page and stays in range', () => {
    expect(carouselPage(0, 300, 3)).toBe(0);
    expect(carouselPage(160, 300, 3)).toBe(1);
    expect(carouselPage(900, 300, 3)).toBe(2);
    expect(carouselPage(-40, 300, 3)).toBe(0);
    expect(carouselPage(10, 0, 3)).toBe(0);
  });
});

describe('galleryFrame', () => {
  it('uses the tallest photo so a tall photo is not squashed by a wide first one', () => {
    const imgs = [{ width: 1600, height: 1200 }, { width: 900, height: 1600 }];
    expect(galleryFrame(imgs, 300)).toEqual({ width: 300, height: 375 });
  });
  it('grows to fit the card and never crops it', () => {
    expect(galleryFrame([{ width: 1600, height: 1200 }], 300, 260, true)).toEqual({ width: 300, height: 260 + CARD_PAGE_PAD });
    expect(galleryFrame([{ width: 1000, height: 1000 }], 300, 120, true)).toEqual({ width: 300, height: 300 });
  });
  it('falls back to a square with nothing to measure', () => {
    expect(galleryFrame([], 200)).toEqual({ width: 200, height: 200 });
  });
});

describe('card + photos pages', () => {
  const ph = { width: 1000, height: 1000 };
  it('counts the card as a page', () => {
    expect(galleryPageCount(true, 2)).toBe(3);
    expect(galleryPageCount(true, 1)).toBe(2);
    expect(galleryPageCount(false, 2)).toBe(2);
  });
  it('swipes for card + 1 photo, card + photos and 2+ photos; not for a card alone or one photo', () => {
    expect(galleryIsCarousel(true, 1)).toBe(true);
    expect(galleryIsCarousel(true, 2)).toBe(true);
    expect(galleryIsCarousel(false, 2)).toBe(true);
    expect(galleryIsCarousel(true, 0)).toBe(false);
    expect(galleryIsCarousel(false, 1)).toBe(false);
  });
  it('page index runs over the card too (card + 1 photo has pages 0 and 1)', () => {
    expect(carouselPage(300, 300, galleryPageCount(true, 1))).toBe(1);
    expect(carouselPage(900, 300, galleryPageCount(true, 1))).toBe(1);
  });
  it('does not start at zero height before the card is measured', () => {
    expect(galleryFrame([{ width: 3000, height: 600 }], 300, 0, true).height).toBe(CARD_MIN_HEIGHT);
    expect(galleryFrame([ph], 300, 0, false).height).toBe(300);
  });
  it('puts the counter bottom-right only on the card page', () => {
    expect(counterOnCardPage(true, 0)).toBe(true);
    expect(counterOnCardPage(true, 1)).toBe(false);
    expect(counterOnCardPage(false, 0)).toBe(false);
  });
  it('opens the info sheet on tap and closes it on dismiss', () => {
    expect(infoSheetNext(false, 'open')).toBe(true);
    expect(infoSheetNext(true, 'open')).toBe(true); // repeated open is idempotent
    expect(infoSheetNext(true, 'dismiss')).toBe(false);
    expect(infoSheetNext(false, 'dismiss')).toBe(false);
    expect(infoSheetNext(infoSheetNext(false, 'open'), 'dismiss')).toBe(false);
  });
});
