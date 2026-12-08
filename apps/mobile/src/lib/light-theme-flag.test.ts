import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('expo-updates', () => ({ channel: 'production' }));
vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('./session', () => ({ useSession: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, Appearance: { getColorScheme: () => 'light', setColorScheme: vi.fn() } }));

vi.mock('./use-active-log', () => ({ useActiveLog: vi.fn() }));
// What the module asked for while it loaded.
const atLoad = vi.hoisted(() => [] as boolean[]);
vi.mock('../theme/light-refresh', () => ({ setLightRefresh: (on: boolean) => (atLoad.push(on), true) }));
vi.mock('../theme/use-appearance', () => ({ redrawScreens: vi.fn() }));

const { LIGHT_THEME_EVERYONE, canApplyLightTheme, lightThemeAtLoad, lightThemeOn } = await import('./light-theme-flag');

describe('light-theme refresh switch', () => {
  it('is rolled out to every client (LIGHT_THEME_EVERYONE is on)', () => {
    expect(LIGHT_THEME_EVERYONE).toBe(true);
    expect(lightThemeOn({ everyone: LIGHT_THEME_EVERYONE, internal: false, ios: true })).toBe(true);
  });
  it('rolled out to everyone, it is switched on while the module loads (before the first frame, no internal check)', () => {
    expect(atLoad).toEqual([true]);
    expect(lightThemeAtLoad({ everyone: true, ios: true })).toBe(true);
  });
  it('switched off again: only internal accounts on iOS get it, and nothing is applied at load', () => {
    expect(lightThemeOn({ everyone: false, internal: true, ios: true })).toBe(true);
    expect(lightThemeOn({ everyone: false, internal: false, ios: true })).toBe(false);
    expect(lightThemeAtLoad({ everyone: false, ios: true })).toBe(false);
  });
  it('Android applies it at load while it is rolled out to everyone (its colours are made refreshed), never otherwise', () => {
    expect(lightThemeAtLoad({ everyone: true, ios: false })).toBe(true);
    expect(lightThemeAtLoad({ everyone: false, ios: false })).toBe(false);
  });
  it('rolled out to everyone: every iOS client gets it, internal or not', () => {
    expect(lightThemeOn({ everyone: true, internal: false, ios: true })).toBe(true);
    expect(lightThemeOn({ everyone: true, internal: true, ios: true })).toBe(true);
  });
  it('Android: on for everyone, never for internal accounts only (its colours are plain strings that cannot change in place)', () => {
    expect(lightThemeOn({ everyone: true, internal: false, ios: false })).toBe(true);
    expect(lightThemeOn({ everyone: false, internal: true, ios: false })).toBe(false);
  });
  it('never redraws the screens while a workout is stored on the phone (it would drop what is being typed)', () => {
    expect(canApplyLightTheme({ workoutStored: true })).toBe(false);
    expect(canApplyLightTheme({ workoutStored: false })).toBe(true);
  });
});
