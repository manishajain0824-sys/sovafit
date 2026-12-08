import { colors } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import { dynamicColor } from './dynamic-color.android';
import { LIGHT_THEME_EVERYONE } from './light-theme-everyone';
import { REFRESH_LIGHT } from './light-refresh';

describe('dynamicColor on Android', () => {
  it('is the refreshed light value while the refresh is rolled out to everyone, never a dark value', () => {
    expect(LIGHT_THEME_EVERYONE).toBe(true);
    expect(dynamicColor('#L', '#D', '#RL', '#RD')).toBe('#RL');
    expect(dynamicColor(colors.light.bg, colors.dark.bg, REFRESH_LIGHT.bg)).toBe(REFRESH_LIGHT.bg);
  });
  it('keeps the light value when a colour has no refreshed value', () => {
    expect(dynamicColor('#L', '#D')).toBe('#L');
    expect(dynamicColor('#L', '#D', undefined, '#RD')).toBe('#L');
  });
});
