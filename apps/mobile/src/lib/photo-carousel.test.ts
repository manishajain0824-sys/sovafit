import { describe, expect, it } from 'vitest';
import { carouselFrame, carouselPage } from './photo-carousel';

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
