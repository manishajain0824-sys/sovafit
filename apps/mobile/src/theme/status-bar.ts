import type { ThemeName } from '@caltracker/design-tokens';

/**
 * The status bar's text colour for a navigator's screens (`statusBarStyle`): light text on Dark, dark text on Light.
 * iOS lets each screen choose it (UIViewControllerBasedStatusBarAppearance), so expo-status-bar's "auto" is ignored
 * there and the clock stayed white after Settings → Light until the app was reopened (2 Dec 2026). Setting it on the
 * screens makes iOS update it the moment the theme changes. Android draws the light theme only, so always dark text.
 */
export function statusBarStyleFor(scheme: ThemeName, os: string): 'light' | 'dark' {
  return os === 'android' || scheme === 'light' ? 'dark' : 'light';
}
