import { THEME_ATTRIBUTE, colors, toCssVariables } from '@caltracker/design-tokens';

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

/** The admin's accent is the copper of docs/design/ui-rules.md in both themes (the shared tokens use it for marks only). */
function copperAccent(c: string): string {
  const mix = (pct: number, over: string) => `color-mix(in srgb, ${c} ${pct}%, ${over})`;
  return (
    `--ct-primary:${c};--ct-primary-hover:${mix(88, 'var(--ct-text)')};--ct-accent-small-line:${c};` +
    `--ct-hero-border:${mix(45, 'var(--ct-divider)')};--ct-hero-glow:${mix(14, 'transparent')};` +
    `--ct-tile-wash-from:${mix(10, 'transparent')};--ct-tile-wash-to:transparent;`
  );
}

/** Leaves out the shared values that `copperAccent` replaces, so each variable is set once. */
function withoutAccent(css: string): string {
  return css.replace(/--ct-(primary|primary-hover|accent-small-line|hero-border|hero-glow|tile-wash-from|tile-wash-to):[^;}]*;/g, '');
}

/**
 * The `--ct-*` variables for both themes. `toThemedCssVariables` swaps only colours in Dark; the admin cards also need
 * the Dark surfaces, shadows and edges, so the whole Dark block is repeated under the theme attribute.
 */
export function adminTokenCss(): string {
  const dark = withoutAccent(toCssVariables('dark'));
  const block = `${dark.slice(':root{'.length, dark.indexOf('}'))}${copperAccent(colors.dark.logoMark)}color-scheme:dark;`;
  return (
    withoutAccent(toCssVariables('light')) +
    `:root{${copperAccent(colors.light.logoMark)}color-scheme:light;}` +
    `:root[${THEME_ATTRIBUTE}="dark"]{${block}}` +
    `@media (prefers-color-scheme: dark){:root[${THEME_ATTRIBUTE}="system"]{${block}}}`
  );
}
