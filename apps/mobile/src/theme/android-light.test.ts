import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({ Platform: { OS: 'android' }, Appearance: { getColorScheme: () => 'dark', setColorScheme: vi.fn() }, useColorScheme: () => 'dark', useWindowDimensions: () => ({ width: 390 }) }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn() } }));

const { schemeFor } = await import('./use-theme');
const { nativeOverrideFor } = await import('./use-appearance');

describe('Android is always Light until a real Android dark mode ships', () => {
  it('useTheme resolves Light on Android whatever the phone says; iOS follows the phone', () => {
    expect(schemeFor('dark', 'android')).toBe('light');
    expect(schemeFor('light', 'android')).toBe('light');
    expect(schemeFor('dark', 'ios')).toBe('dark');
    expect(schemeFor('light', 'ios')).toBe('light');
    expect(schemeFor(null, 'ios')).toBe('light');
  });
  it('the native override is Light on Android for every Appearance choice; iOS keeps its own', () => {
    expect(nativeOverrideFor('system', 'android')).toBe('light');
    expect(nativeOverrideFor('dark', 'android')).toBe('light');
    expect(nativeOverrideFor('system', 'ios')).toBe('auto');
    expect(nativeOverrideFor('dark', 'ios')).toBe('dark');
    expect(nativeOverrideFor('light', 'ios')).toBe('light');
  });
});
