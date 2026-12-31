import { colors } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import { REFRESH_EXTRA_DARK } from './dark-refresh';
import { lensFill, TAB_LENS_TINT } from './tab-lens';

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
