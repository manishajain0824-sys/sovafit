import { describe, expect, it } from 'vitest';
import { colors, CONTRAST_PAIRS, contrastRatio, type ColorToken, type ThemeName } from '../src/index';

describe('contrastRatio', () => {
  it('computes black-ish on white', () => {
    expect(contrastRatio('#121212', '#FFFFFF')).toBeCloseTo(18.73, 1);
  });
  it('accepts short hex', () => {
    expect(contrastRatio('#000', '#FFF')).toBeCloseTo(21, 5);
  });
  it('blends an alpha foreground onto the background', () => {
    expect(contrastRatio('rgba(0, 0, 0, 1)', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('rgba(0, 0, 0, 0)', '#FFFFFF')).toBeCloseTo(1, 5);
  });
});

// TH1: every text/background pair ≥ 4.5 : 1, large text, icons and UI outlines ≥ 3 : 1, in BOTH themes.
describe.each(['light', 'dark'] as const satisfies readonly ThemeName[])('CONTRAST_PAIRS in %s', (theme) => {
  const c = colors[theme];
  it.each(CONTRAST_PAIRS.map((p) => [`${p.fg} on ${p.bg} (${p.use})`, p] as const))('%s', (_n, p) => {
    expect(contrastRatio(c[p.fg], c[p.bg])).toBeGreaterThanOrEqual(p.min);
  });
});

describe('the pair list', () => {
  const has = (fg: ColorToken, bg: ColorToken, min: number) => CONTRAST_PAIRS.some((p) => p.fg === fg && p.bg === bg && p.min >= min);

  it('covers the TH1 minimums', () => {
    for (const bg of ['bg', 'card', 'fill'] as const) {
      expect(has('text', bg, 4.5)).toBe(true);
      expect(has('text2', bg, 4.5)).toBe(true);
      expect(has('copperText', bg, 4.5)).toBe(true);
    }
    expect(has('onPrimary', 'primary', 4.5)).toBe(true);
    expect(has('onSelected', 'selected', 4.5)).toBe(true);
    expect(has('line', 'bg', 3)).toBe(true);
    expect(has('line', 'card', 3)).toBe(true);
    for (const s of ['success', 'warning', 'info', 'error'] as const) for (const bg of ['bg', 'card', 'fill'] as const) expect(has(s, bg, 4.5)).toBe(true);
  });

  it('matches the PO decisions on buttons, secondary text and dark error', () => {
    expect(colors.light.primary).toBe('#8E5030');
    expect(colors.light.onPrimary).toBe('#FFFFFF');
    expect(colors.dark.primary).toBe('#B8734F');
    expect(colors.dark.onPrimary).toBe('#171717');
    expect(colors.light.text2).toBe('#5F5750');
    expect(colors.dark.error).toBe('#D9837A');
  });

  it('holds done text to 4.5 : 1 on every surface it sits on, the live view\'s "on now" row included', () => {
    for (const bg of ['bg', 'card', 'fill', 'successBg', 'warningBg'] as const) expect(has('successText', bg, 4.5)).toBe(true);
  });

  it('uses the saturated done-text green the coach asked for, apart from the teal exercise colour and error red', () => {
    expect(colors.light.successText).toBe('#1C6B37');
    expect(colors.dark.successText).toBe('#74C98A');
    // The ✓ circles and done fills keep the sage they had.
    expect(colors.light.success).toBe('#3C674E');
    expect(colors.dark.success).toBe('#8FAE9B');
    const hue = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
      const max = Math.max(r, g, b);
      const d = max - Math.min(r, g, b);
      const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return (h * 60 + 360) % 360;
    };
    const apart = (a: string, b: string) => Math.min(Math.abs(hue(a) - hue(b)), 360 - Math.abs(hue(a) - hue(b)));
    for (const t of ['light', 'dark'] as const) {
      const c = colors[t];
      expect(apart(c.successText, c.exercise3)).toBeGreaterThanOrEqual(30);
      expect(apart(c.successText, c.error)).toBeGreaterThanOrEqual(90);
    }
  });

  it('documents why brand copper is never small text on light', () => {
    expect(contrastRatio(colors.light.brand, colors.light.bg)).toBeLessThan(4.5);
  });
});
