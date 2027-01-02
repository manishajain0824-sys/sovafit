import type { ThemeName } from '@caltracker/design-tokens';

/**
 * The status bar's text colour for a navigator's screens (`statusBarStyle`): light text on Dark, dark text on Light.
 * iOS lets each screen choose it (UIViewControllerBasedStatusBarAppearance), so expo-status-bar's "auto" is ignored
 * there and the clock stayed white after Settings → Light until the app was reopened (2 Dec 2026). Setting it on the
 * screens makes iOS update it the moment the theme changes. Android does the same (its theme is the one its code
 * started in: useTheme's scheme).
 */
export function statusBarStyleFor(scheme: ThemeName): 'light' | 'dark' {
  return scheme === 'light' ? 'dark' : 'light';
}

/** The sticker reveal's status bar. Android follows the theme; the iPhone keeps its light text. */
export function revealStatusBarStyle(os: string, scheme: ThemeName): 'light' | 'dark' {
  return os === 'android' ? statusBarStyleFor(scheme) : 'light';
}
