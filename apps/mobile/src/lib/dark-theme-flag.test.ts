import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('expo-updates', () => ({ channel: 'production' }));
vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('./session', () => ({ useSession: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, Appearance: { getColorScheme: () => 'light', setColorScheme: vi.fn() } }));

vi.mock('./use-active-log', () => ({ useActiveLog: vi.fn() }));
// What the module asked for while it loaded.
const atLoad = vi.hoisted(() => [] as boolean[]);
vi.mock('../theme/dark-refresh', () => ({ setDarkRefresh: (on: boolean) => (atLoad.push(on), true) }));
vi.mock('../theme/use-appearance', () => ({ redrawScreens: vi.fn() }));

const { DARK_THEME_EVERYONE, canApplyDarkTheme, darkThemeAtLoad, darkThemeOn } = await import('./dark-theme-flag');

describe('dark-theme refresh switch', () => {
  it('is for internal accounts only (DARK_THEME_EVERYONE is off)', () => {
    expect(DARK_THEME_EVERYONE).toBe(false);
    expect(darkThemeOn({ everyone: DARK_THEME_EVERYONE, internal: false, ios: true })).toBe(false);
    expect(darkThemeOn({ everyone: DARK_THEME_EVERYONE, internal: true, ios: true })).toBe(true);
  });
  it('internal accounts only, nothing is applied while the module loads', () => {
    expect(atLoad).toEqual([]);
  });
  it('rolled out to everyone, it would be switched on at load (before the first frame, no internal check)', () => {
    expect(darkThemeAtLoad({ everyone: true, ios: true })).toBe(true);
  });
  it('only internal accounts on iOS get it, and nothing is applied at load', () => {
    expect(darkThemeOn({ everyone: false, internal: true, ios: true })).toBe(true);
    expect(darkThemeOn({ everyone: false, internal: false, ios: true })).toBe(false);
    expect(darkThemeAtLoad({ everyone: false, ios: true })).toBe(false);
  });
  it('Android never applies it at load', () => {
    expect(darkThemeAtLoad({ everyone: true, ios: false })).toBe(false);
  });
  it('rolled out to everyone: every iOS client gets it, internal or not', () => {
    expect(darkThemeOn({ everyone: true, internal: false, ios: true })).toBe(true);
    expect(darkThemeOn({ everyone: true, internal: true, ios: true })).toBe(true);
  });
  it('never on Android (its colours are plain strings that cannot change in place)', () => {
    expect(darkThemeOn({ everyone: true, internal: true, ios: false })).toBe(false);
  });
  it('never redraws the screens while a workout is stored on the phone (it would drop what is being typed)', () => {
    expect(canApplyDarkTheme({ workoutStored: true })).toBe(false);
    expect(canApplyDarkTheme({ workoutStored: false })).toBe(true);
  });
});
