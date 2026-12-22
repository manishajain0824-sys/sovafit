import { describe, expect, it, vi } from 'vitest';
import { contrastRatio } from '@caltracker/design-tokens';

vi.mock('react-native', () => ({ PlatformColor: vi.fn(), DynamicColorIOS: vi.fn(), Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios } }));

const { onPhoto, PHOTO_SHADE, PHOTO_SHADE_LIGHT, PHOTO_TEXT_EDGE, PHOTO_TITLE_EDGE, photoShade, photoTextShadow } = await import('./theme');

describe('workout card photos (v2)', () => {
  it('shades the photo subtly: strongest on the left, nearly clear on the right, never solid', () => {
    expect(photoShade()).toBe('linear-gradient(90deg, rgba(23, 21, 19, 0.8) 0%, rgba(23, 21, 19, 0.68) 50%, rgba(23, 21, 19, 0.25) 80%, rgba(23, 21, 19, 0.08) 100%)');
    expect(PHOTO_SHADE[0][0]).toBe(0);
    expect(PHOTO_SHADE[PHOTO_SHADE.length - 1][0]).toBe(100);
    for (let i = 1; i < PHOTO_SHADE.length; i++) expect(PHOTO_SHADE[i][1]).toBeLessThan(PHOTO_SHADE[i - 1][1]);
    expect(Math.max(...PHOTO_SHADE.map(([, a]) => a))).toBeLessThan(1);
  });

  it('keeps the words over the stronger half of the shade', () => {
    const alphaAt = (x: number) => {
      const i = PHOTO_SHADE.findIndex(([at]) => at >= x * 100);
      const [x0, a0] = PHOTO_SHADE[i - 1];
      const [x1, a1] = PHOTO_SHADE[i];
      return a0 + ((x * 100 - x0) / (x1 - x0)) * (a1 - a0);
    };
    expect(PHOTO_TEXT_EDGE).toBeLessThanOrEqual(PHOTO_TITLE_EDGE);
    expect(alphaAt(PHOTO_TITLE_EDGE)).toBeGreaterThanOrEqual(0.45);
  });

  it('reads on the plain shade alone (the photo still loading)', () => {
    for (const fg of [onPhoto.text, onPhoto.text2, onPhoto.done, onPhoto.copper]) expect(contrastRatio(fg, onPhoto.shade)).toBeGreaterThanOrEqual(7);
    expect(photoTextShadow.textShadowRadius).toBeGreaterThan(0);
  });

  it('Light photos get a slightly stronger shade; Dark and no theme keep the current one', () => {
    expect(photoShade('dark')).toBe(photoShade());
    expect(photoShade('light')).not.toBe(photoShade());
    expect(photoShade('light')).toContain('rgba(23, 21, 19, 0.86) 0%');
    expect(PHOTO_SHADE_LIGHT.map(([at]) => at)).toEqual(PHOTO_SHADE.map(([at]) => at));
    PHOTO_SHADE_LIGHT.forEach(([, a], i) => {
      expect(a).toBeGreaterThan(PHOTO_SHADE[i][1]);
      expect(a).toBeLessThan(1);
    });
  });
});
