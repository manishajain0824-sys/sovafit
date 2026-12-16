import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('expo-updates', () => ({ channel: 'production', reloadAsync: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('./session', () => ({ useSession: vi.fn() }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, Appearance: { getColorScheme: () => 'light', setColorScheme: vi.fn() }, DevSettings: { reload: vi.fn() } }));
vi.mock('expo-secure-store', () => ({ getItem: vi.fn(), setItem: vi.fn() }));

vi.mock('./use-active-log', () => ({ useActiveLog: vi.fn() }));
// What the module asked for while it loaded.
const atLoad = vi.hoisted(() => [] as boolean[]);
vi.mock('../theme/dark-refresh', () => ({ setDarkRefresh: (on: boolean) => (atLoad.push(on), true) }));
vi.mock('../theme/use-appearance', () => ({ redrawScreens: vi.fn() }));

const { DARK_THEME_EVERYONE, canApplyDarkTheme, darkThemeAtLoad, darkThemeOn } = await import('./dark-theme-flag');

describe('dark-theme refresh switch', () => {
  it('is for internal accounts only (DARK_THEME_EVERYONE is off)', () => {
    expect(DARK_THEME_EVERYONE).toBe(false);
    expect(darkThemeOn({ everyone: DARK_THEME_EVERYONE, internal: false })).toBe(false);
    expect(darkThemeOn({ everyone: DARK_THEME_EVERYONE, internal: true })).toBe(true);
  });
  it('internal accounts only, nothing is applied while the module loads', () => {
    expect(atLoad).toEqual([]);
  });
  it('rolled out to everyone, it would be switched on at load (before the first frame, no internal check)', () => {
    expect(darkThemeAtLoad({ everyone: true, savedAndroid: false })).toBe(true);
  });
  it('at load: off for everyone but a phone whose Android colours were made with it', () => {
    expect(darkThemeAtLoad({ everyone: false, savedAndroid: false })).toBe(false);
    expect(darkThemeAtLoad({ everyone: false, savedAndroid: true })).toBe(true);
  });
  it('rolled out to everyone: every client gets it, internal or not (Android too, same gate as iOS)', () => {
    expect(darkThemeOn({ everyone: true, internal: false })).toBe(true);
    expect(darkThemeOn({ everyone: true, internal: true })).toBe(true);
  });
  it('never redraws the screens while a workout is stored on the phone (it would drop what is being typed)', () => {
    expect(canApplyDarkTheme({ workoutStored: true })).toBe(false);
    expect(canApplyDarkTheme({ workoutStored: false })).toBe(true);
  });
});
