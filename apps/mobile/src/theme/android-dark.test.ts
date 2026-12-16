import { describe, expect, it, vi } from 'vitest';

// Android, the phone in Light but Dark chosen in the app (saved on the phone): the app's code starts in Dark.
vi.mock('react-native', () => ({ Platform: { OS: 'android' }, Appearance: { getColorScheme: () => 'light', setColorScheme: vi.fn(), addChangeListener: vi.fn() }, DevSettings: { reload: vi.fn() }, useColorScheme: () => 'light', useWindowDimensions: () => ({ width: 390 }) }));
vi.mock('expo-secure-store', () => ({ getItem: (k: string) => (k === 'caltracker.android.appearance' ? 'dark' : null), setItem: vi.fn() }));
vi.mock('expo-updates', () => ({ reloadAsync: vi.fn() }));
// Vitest doesn't pick platform files; the app on Android uses dynamic-color.android.ts.
vi.mock('./dynamic-color', async () => import('./dynamic-color.android'));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn() } }));

const { schemeFor } = await import('./use-theme');
const { palette } = await import('./theme');
const { colors } = await import('@caltracker/design-tokens');

describe('Android dark mode', () => {
  it('useTheme draws the theme the code started in, whatever the phone says now; iOS follows the phone', () => {
    expect(schemeFor('light', 'android')).toBe('dark');
    expect(schemeFor('light', 'android', 'light')).toBe('light');
    expect(schemeFor('dark', 'ios')).toBe('dark');
    expect(schemeFor('light', 'ios')).toBe('light');
    expect(schemeFor(null, 'ios')).toBe('light');
  });
  it('StyleSheet colours are made for the same theme (no mixed screens)', () => {
    expect(palette.bg).toBe(colors.dark.bg);
    expect(palette.text).toBe(colors.dark.text);
  });
});
