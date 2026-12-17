import { THEME_ATTRIBUTE, toCssVariables } from '@caltracker/design-tokens';

/** Appearance: Light, Dark, or Auto (follow the device). Kept in a cookie so the server paints the right theme first. */
export type Theme = 'light' | 'dark' | 'system';

export const THEMES: ReadonlyArray<{ value: Theme; label: string }> = [
  { value: 'system', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export const THEME_COOKIE = 'ct-admin-theme';

export function parseTheme(value: string | undefined): Theme {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function themeCookie(theme: Theme): string {
  return `${THEME_COOKIE}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

/**
 * The `--ct-*` variables for both themes. `toThemedCssVariables` swaps only colours in Dark; the admin cards also need
 * the Dark surfaces, shadows and edges, so the whole Dark block is repeated under the theme attribute.
 */
export function adminTokenCss(): string {
  const dark = toCssVariables('dark');
  const block = `${dark.slice(':root{'.length, dark.indexOf('}'))}color-scheme:dark;`;
  return (
    toCssVariables('light') +
    `:root{color-scheme:light;}` +
    `:root[${THEME_ATTRIBUTE}="dark"]{${block}}` +
    `@media (prefers-color-scheme: dark){:root[${THEME_ATTRIBUTE}="system"]{${block}}}`
  );
}
