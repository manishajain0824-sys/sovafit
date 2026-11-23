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

  it('documents why brand copper is never small text on light', () => {
    expect(contrastRatio(colors.light.brand, colors.light.bg)).toBeLessThan(4.5);
  });
});
