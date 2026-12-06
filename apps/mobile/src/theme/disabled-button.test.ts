import { describe, expect, it } from 'vitest';
import { colors, contrastRatio, type ColorToken } from '@caltracker/design-tokens';
import { REFRESH_DARK } from './dark-refresh';
import { REFRESH_LIGHT } from './light-refresh';
import { DISABLED_OUTLINE_WIDTH, disabledButtonColors } from './disabled-button';

// Design review of #216: a disabled button ("Ask again") was 2.45 : 1 in Light and 3.06 : 1 in Dark. Design review of
// #224: the muted fill alone is 1.01 : 1 on the light-refresh page, so a disabled button needs an outline to keep its
// shape. Every ratio here is computed from the theme's colour values, never from source text.
const THEMES: Record<string, Record<ColorToken, string>> = {
  light: colors.light,
  dark: colors.dark,
  'light refresh': REFRESH_LIGHT,
  'dark refresh': REFRESH_DARK,
};

describe('disabled button', () => {
  for (const [name, c] of Object.entries(THEMES)) {
    const off = disabledButtonColors(c);
    it(`${name}: the label reads at 4.5 : 1 or more on the fill`, () => {
      expect(contrastRatio(off.label, off.fill)).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: the outline is 3 : 1 or more against the page and a card`, () => {
      expect(contrastRatio(off.outline, c.bg)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(off.outline, c.card)).toBeGreaterThanOrEqual(3);
    });
    it(`${name}: uses the theme's own fill, secondary text and strong border`, () => {
      expect(off).toEqual({ fill: c.fill, label: c.text2, outline: c.borderStrong });
    });
  }

  it('the light-refresh fill alone has no visible edge (why the outline is needed)', () => {
    expect(contrastRatio(REFRESH_LIGHT.fill, REFRESH_LIGHT.bg)).toBeLessThan(1.5);
    expect(contrastRatio(REFRESH_LIGHT.fill, REFRESH_LIGHT.card)).toBeLessThan(1.5);
  });

  it('the outline is 1 pt', () => {
    expect(DISABLED_OUTLINE_WIDTH).toBe(1);
  });
});
