import { DEFAULT_APPEARANCE, colors, parseAppearance, type Appearance } from '@caltracker/design-tokens';

/**
 * The coach site's Appearance (Match my device / Light / Dark). It is saved per browser in a cookie, so the server
 * writes `<html data-theme="…">` into the very first HTML and the page never flashes the wrong theme. The coach site
 * starts Dark (PO, 2026-11-23). `system` follows the computer's setting through CSS (`prefers-color-scheme`).
 */
export const THEME_COOKIE = 'ct-theme';
/** One year: the choice should outlive a normal browser session. */
const ONE_YEAR = 60 * 60 * 24 * 365;

export const WEB_DEFAULT_APPEARANCE: Appearance = DEFAULT_APPEARANCE.web;

/** The appearance saved in the cookie, or the site default. */
export function appearanceFromCookie(value: string | undefined): Appearance {
  return parseAppearance(value, WEB_DEFAULT_APPEARANCE);
}

/** The `document.cookie` string that saves an appearance for this browser. */
export function themeCookie(appearance: Appearance): string {
  return `${THEME_COOKIE}=${appearance}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax`;
}

/** Browser chrome colours (`<meta name="theme-color">`, `color-scheme`) for an appearance. */
export function themeChrome(appearance: Appearance): {
  colorScheme: 'light' | 'dark' | 'light dark';
  themeColor: string | { media: string; color: string }[];
} {
  if (appearance === 'light') return { colorScheme: 'light', themeColor: colors.light.bg };
  if (appearance === 'dark') return { colorScheme: 'dark', themeColor: colors.dark.bg };
  return {
    colorScheme: 'light dark',
    themeColor: [
      { media: '(prefers-color-scheme: light)', color: colors.light.bg },
      { media: '(prefers-color-scheme: dark)', color: colors.dark.bg },
    ],
  };
}

/**
 * Switches this browser to an appearance at once: the page's `data-theme`, the cookie the server reads on the next
 * page, and the browser bar colour for a fixed choice (Match my device gets its two-colour version on the next load).
 */
export function applyAppearance(appearance: Appearance): void {
  document.documentElement.dataset.theme = appearance;
  document.cookie = themeCookie(appearance);
  const { themeColor } = themeChrome(appearance);
  if (typeof themeColor === 'string') {
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
      m.content = themeColor;
    });
  }
}
