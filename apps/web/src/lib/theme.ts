import { DEFAULT_APPEARANCE, colors, parseAppearance, type Appearance } from '@caltracker/design-tokens';
import { DARK_REFRESH_TOKENS } from './dark-refresh';
import { REFRESH_TOKENS, lookOnFromCookie } from './light-refresh';

/**
 * The coach site's Appearance (Match my device / Light / Dark). It is saved per browser in a cookie, so the server
 * writes `<html data-theme="…">` into the very first HTML and the page never flashes the wrong theme. The coach site
 * starts Dark (PO, 2026-11-23). `system` follows the computer's setting through CSS (`prefers-color-scheme`).
 */
export const THEME_COOKIE = 'ct-theme';
/** One year: the choice should outlive a normal browser session. */
const ONE_YEAR = 60 * 60 * 24 * 365;

export const WEB_DEFAULT_APPEARANCE: Appearance = DEFAULT_APPEARANCE.web;

/**
 * The appearance saved in the cookie, or the default: Dark, or Match my device while the light refresh is on for this
 * browser (`look`: the ct-look cookie's value, lib/light-refresh.ts). An explicit Light or Dark is always kept.
 */
export function appearanceFromCookie(value: string | undefined, look?: string): Appearance {
  return parseAppearance(value, defaultAppearance(lookOnFromCookie(look)));
}

/** The default appearance when the coach never picked one. */
export function defaultAppearance(refresh: boolean): Appearance {
  return refresh ? 'system' : WEB_DEFAULT_APPEARANCE;
}

/** Whether this browser saved an appearance (Profile › Appearance), as opposed to using the default. */
export function hasSavedAppearance(value: string | undefined): boolean {
  return value === 'system' || value === 'light' || value === 'dark';
}

/** A cookie's value from `document.cookie` (browser only). */
export function browserCookie(name: string): string | undefined {
  const part = document.cookie.split(';').find((c) => c.trim().startsWith(`${name}=`));
  return part?.trim().slice(name.length + 1);
}

/** The `document.cookie` string that saves an appearance for this browser. */
export function themeCookie(appearance: Appearance): string {
  return `${THEME_COOKIE}=${appearance}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax`;
}

/**
 * Browser chrome colours (`<meta name="theme-color">`, `color-scheme`) for an appearance. `refresh` / `darkRefresh`:
 * the light / dark refresh is on (lib/light-refresh.ts, lib/dark-refresh.ts), so that page colour is the refreshed one.
 */
export function themeChrome(appearance: Appearance, refresh = false, darkRefresh = false): {
  colorScheme: 'light' | 'dark' | 'light dark';
  themeColor: string | { media: string; color: string }[];
} {
  const lightBg = refresh ? (REFRESH_TOKENS.bg ?? colors.light.bg) : colors.light.bg;
  const darkBg = darkRefresh ? (DARK_REFRESH_TOKENS.bg ?? colors.dark.bg) : colors.dark.bg;
  if (appearance === 'light') return { colorScheme: 'light', themeColor: lightBg };
  if (appearance === 'dark') return { colorScheme: 'dark', themeColor: darkBg };
  return {
    colorScheme: 'light dark',
    themeColor: [
      { media: '(prefers-color-scheme: light)', color: lightBg },
      { media: '(prefers-color-scheme: dark)', color: darkBg },
    ],
  };
}

/**
 * The coach pages' viewport (app/(coach)/layout.tsx and app/(coach-shell)/layout.tsx; Next.js merges it into the root
 * layout's chrome colours): `viewport-fit=cover`. Without it iOS reports every env(safe-area-inset-*) as 0, yet a
 * home-screen web app on iPad draws the page under its status bar, so the coach sidebar's logo and the page header sat
 * under the clock. With it the insets are real and the coach frame pads by them (app/(coach)/coach.module.css). Coach
 * pages only: the public pages (site, legal, sign-in) don't pad for a notch, and without `cover` Safari keeps them clear
 * of it on an iPhone held sideways. The prebuilt shell pages worker.ts serves come from (coach-shell), so they have it.
 */
export const COACH_VIEWPORT = { viewportFit: 'cover' } as const;

/**
 * Switches this browser to an appearance at once: the page's `data-theme`, the cookie the server reads on the next
 * page, and the browser bar colour (`<meta name="theme-color">`), rebuilt for the choice: one colour for Light or
 * Dark, a light and a dark one (by media query) for Match my device.
 */
export function applyAppearance(appearance: Appearance): void {
  document.cookie = themeCookie(appearance);
  showAppearance(appearance);
}

/** Draws an appearance without saving it (the default changing with the light refresh's switch). */
export function showAppearance(appearance: Appearance): void {
  document.documentElement.dataset.theme = appearance;
  const root = document.documentElement;
  const { colorScheme, themeColor } = themeChrome(appearance, root.dataset.look === 'refresh', root.dataset.lookDark === 'refresh');
  document.documentElement.style.colorScheme = colorScheme;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  const entries = typeof themeColor === 'string' ? [{ media: null, color: themeColor }] : themeColor;
  for (const e of entries) {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = e.color;
    if (e.media) meta.media = e.media;
    document.head.appendChild(meta);
  }
}
