import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('expo-updates', () => ({ channel: 'production' }));
vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('./session', () => ({ useSession: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, Appearance: { getColorScheme: () => 'light', setColorScheme: vi.fn() } }));

vi.mock('./use-active-log', () => ({ useActiveLog: vi.fn() }));

const { LIGHT_THEME_EVERYONE, canApplyLightTheme, lightThemeOn } = await import('./light-theme-flag');

describe('light-theme refresh switch', () => {
  it('ships to internal accounts only (LIGHT_THEME_EVERYONE is off)', () => {
    expect(LIGHT_THEME_EVERYONE).toBe(false);
  });
  it('an internal account on iOS (iPhone or iPad) gets the refresh; every other client keeps today\'s light theme', () => {
    expect(lightThemeOn({ everyone: LIGHT_THEME_EVERYONE, internal: true, ios: true })).toBe(true);
    expect(lightThemeOn({ everyone: LIGHT_THEME_EVERYONE, internal: false, ios: true })).toBe(false);
  });
  it('rolled out to everyone: every iOS client gets it, internal or not', () => {
    expect(lightThemeOn({ everyone: true, internal: false, ios: true })).toBe(true);
    expect(lightThemeOn({ everyone: true, internal: true, ios: true })).toBe(true);
  });
  it('never on Android (its colours are plain strings that cannot change in place)', () => {
    expect(lightThemeOn({ everyone: true, internal: true, ios: false })).toBe(false);
  });
  it('never redraws the screens while a workout is stored on the phone (it would drop what is being typed)', () => {
    expect(canApplyLightTheme({ workoutStored: true })).toBe(false);
    expect(canApplyLightTheme({ workoutStored: false })).toBe(true);
  });
});
