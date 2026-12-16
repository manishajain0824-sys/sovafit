import { colors } from '@caltracker/design-tokens';
import { describe, expect, it, vi } from 'vitest';

// A phone in Dark with nothing saved: Match my phone, so the app's code starts in Dark.
vi.mock('react-native', () => ({ Platform: { OS: 'android' }, Appearance: { getColorScheme: () => 'dark' } }));
vi.mock('expo-secure-store', () => ({ getItem: () => null, setItem: vi.fn() }));

const { dynamicColor } = await import('./dynamic-color.android');
const { START } = await import('./android-start');

describe('dynamicColor on Android', () => {
  it('starts in the phone’s Dark with Match my phone', () => {
    expect(START).toEqual({ choice: 'system', scheme: 'dark', darkRefresh: false });
  });
  it('returns the dark value when the start-up theme is Dark (no dark refresh without its gate)', () => {
    expect(dynamicColor('#L', '#D', '#RL', '#RD')).toBe('#D');
    expect(dynamicColor(colors.light.bg, colors.dark.bg)).toBe(colors.dark.bg);
  });
});
