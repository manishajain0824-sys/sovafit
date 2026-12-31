import { colors } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import { REFRESH_EXTRA_DARK } from './dark-refresh';
import { lensFill, TAB_LENS_RIM, TAB_LENS_TINT } from './tab-lens';

describe('lensFill', () => {
  it('is the bar colour with 7 % of the accent mark, as drawn', () => {
    expect(lensFill('#FFFFFF', '#687D91')).toBe('#F4F6F7');
    expect(lensFill('#1D1F21', '#E27D3D')).toBe('#2B2623');
  });
});

describe('TAB_LENS_TINT', () => {
  it("is the drawing's lens colour over the real bar, at 90 %", () => {
    expect(colors.light.card).toBe('#FFFFFF');
    expect(REFRESH_EXTRA_DARK.tabBar).toBe('#1D1F21');
    expect(TAB_LENS_TINT).toEqual({ light: '#F4F6F7E6', dark: '#2B2623E6' });
  });
});

describe('TAB_LENS_RIM', () => {
  it("is the drawing's glass edge: a light rim, inner light and a soft drop shadow under the bubble", () => {
    expect(TAB_LENS_RIM.light.borderColor).toBe('rgba(78,98,117,0.28)');
    expect(TAB_LENS_RIM.dark.borderColor).toBe('rgba(243,233,222,0.24)');
    for (const rim of [TAB_LENS_RIM.light, TAB_LENS_RIM.dark]) {
      expect(rim.boxShadow.match(/inset/g)).toHaveLength(4);
      expect(rim.boxShadow).toMatch(/, 0 10px 2[24]px -6px rgba\(/);
    }
  });
});
