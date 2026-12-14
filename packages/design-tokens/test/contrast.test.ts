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
    }
    for (const bg of ['bg', 'card'] as const) expect(has('copperText', bg, 4.5)).toBe(true);
    expect(has('copperText', 'fill', 4.5)).toBe(false); // Dark #D47B45 is 4.36 on fill: use text there
    expect(has('onPrimary', 'primary', 4.5)).toBe(true);
    expect(has('onSelected', 'selected', 4.5)).toBe(true);
    expect(has('line', 'bg', 3)).toBe(true);
    expect(has('line', 'card', 3)).toBe(true);
    for (const s of ['success', 'warning', 'info', 'error'] as const) for (const bg of ['bg', 'card', 'fill'] as const) expect(has(s, bg, 4.5)).toBe(true);
  });

  it('matches the PO decisions on buttons, secondary text and dark error', () => {
    // Owner 12 Dec: Dark copper #E27D3D (Obsidian label), Light Deep Slate (white label), deep copper pressed.
    expect(colors.light.primary).toBe('#4E6275');
    expect(colors.light.onPrimary).toBe('#FFFFFF');
    expect(colors.dark.primary).toBe('#E27D3D');
    expect(colors.dark.onPrimary).toBe('#17191B');
    expect(colors.dark.primaryPressed).toBe('#8E5030');
    expect(colors.dark.onPressed).toBe('#FFFFFF');
    expect(colors.light.text2).toBe('#41464B');
    expect(colors.light.text3).toBe('#63676C');
    expect(colors.light.controlEdge).toBe('#7E8A96');
    expect(colors.dark.dataSlateLine).toBe('#7F97AD');
    expect(colors.dark.error).toBe('#E07A6A');
  });

  it('holds done text to 4.5 : 1 on every surface it sits on, the live view\'s "on now" row included', () => {
    for (const bg of ['bg', 'card', 'fill', 'successBg', 'warningBg'] as const) expect(has('successText', bg, 4.5)).toBe(true);
  });

  it('keeps the ✓ on a filled done circle readable (4.5 : 1) and the fills visible on every surface, in both themes', () => {
    expect(has('onSuccess', 'success', 4.5)).toBe(true);
    for (const bg of ['bg', 'card', 'fill', 'successBg'] as const) expect(has('success', bg, 4.5)).toBe(true);
    for (const t of ['light', 'dark'] as const) {
      expect(contrastRatio(colors[t].onSuccess, colors[t].success)).toBeGreaterThanOrEqual(4.5);
      for (const bg of ['bg', 'card', 'fill', 'successBg', 'warningBg'] as const) {
        expect(contrastRatio(colors[t].success, colors[t][bg])).toBeGreaterThanOrEqual(4.5);
      }
    }
    // Dark text on the bright dark-theme green, white on the deep light-theme green.
    expect(colors.dark.onSuccess).toBe('#17191B');
    expect(colors.light.onSuccess).toBe('#FFFFFF');
  });

  it('keeps the done-text green apart from the teal exercise colour and error red', () => {
    expect(colors.light.successText).toBe('#2F6F43');
    expect(colors.dark.successText).toBe('#6FBF8A');
    // ✓ circles, rail dots and done fills use the same green as done text (PO, 2026-11-28).
    expect(colors.light.success).toBe(colors.light.successText);
    expect(colors.dark.success).toBe(colors.dark.successText);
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

// DT-1 (dual theme): the spec's known failures stay failures, so nobody "fixes" them back to the spec hexes.
describe('DT-1 spec conflicts (WCAG 2.x)', () => {
  const cr = contrastRatio;
  it('Dark: copper #E27D3D is AA text on bg / card / Iron Stone; white on it is not; the Obsidian label is', () => {
    for (const bg of ['#17191B', '#232527', '#2C2E30']) expect(cr('#E27D3D', bg)).toBeGreaterThanOrEqual(4.5);
    expect(cr('#FFFFFF', '#E27D3D')).toBeLessThan(3);
    expect(cr('#17191B', '#E27D3D')).toBeGreaterThanOrEqual(4.5);
    expect(cr('#FFFFFF', '#8E5030')).toBeGreaterThanOrEqual(4.5);
    expect(cr('#17191B', '#8E5030')).toBeLessThan(4.5);
  });
  it('Dark: secondary copper #B8734F is marks only (under 4.5 on cards); Moon Slate #4E6275 fails as a line, #7F97AD passes', () => {
    expect(cr('#B8734F', '#232527')).toBeLessThan(4.5);
    expect(cr('#B8734F', '#17191B')).toBeGreaterThanOrEqual(3);
    expect(cr('#4E6275', '#232527')).toBeLessThan(3);
    expect(cr('#7F97AD', '#17191B')).toBeGreaterThanOrEqual(4.5);
    expect(cr('#7F97AD', '#232527')).toBeGreaterThanOrEqual(4.5);
  });
  it('Light: Slate #687D91 fails as text and under white labels; Deep Slate #4E6275 passes', () => {
    for (const bg of ['#F0F0ED', '#FFFFFF', '#E6EBEF']) {
      expect(cr('#687D91', bg)).toBeLessThan(4.5);
      expect(cr('#4E6275', bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(cr('#FFFFFF', '#687D91')).toBeLessThan(4.5);
    expect(cr('#FFFFFF', '#4E6275')).toBeGreaterThanOrEqual(4.5);
    expect(cr('#FFFFFF', '#3F5061')).toBeGreaterThanOrEqual(4.5);
    for (const bg of ['#F0F0ED', '#FFFFFF', '#F6F6F4', '#E6EBEF']) expect(cr('#687D91', bg)).toBeGreaterThanOrEqual(3);
  });
  it('Light: Stone #777A7D fails as caption text (use #63676C); Silver Mist and Mist alone cannot mark an edge or a selection', () => {
    for (const bg of ['#F0F0ED', '#FFFFFF', '#F6F6F4']) {
      expect(cr('#777A7D', bg)).toBeLessThan(4.5);
      expect(cr('#63676C', bg)).toBeGreaterThanOrEqual(4.5);
    }
    expect(cr('#DCE2E6', '#FFFFFF')).toBeLessThan(1.5);
    expect(cr('#E6EBEF', '#FFFFFF')).toBeLessThan(1.5);
    expect(cr('#7E8A96', '#FFFFFF')).toBeGreaterThanOrEqual(3);
    expect(cr('#7E8A96', '#F0F0ED')).toBeGreaterThanOrEqual(3);
  });
  it('card vs page: Dark is tonal (1.15 : 1), Light needs the hairline (1.14 : 1)', () => {
    expect(cr(colors.dark.card, colors.dark.bg)).toBeGreaterThanOrEqual(1.1);
    expect(cr(colors.light.card, colors.light.bg)).toBeLessThan(1.2);
  });
});
