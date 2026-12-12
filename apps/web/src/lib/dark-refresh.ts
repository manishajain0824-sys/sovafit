import { colors, type ColorToken } from '@caltracker/design-tokens';
import { LOOK_COOKIE } from './light-refresh';

// The coach website's DARK-theme refresh (approved mockup, 3 Dec 2026: sovafit-ops/mockups/coach-dark-theme; design
// note docs/superpowers/specs/2026-12-03-coach-dark-theme-design.md). The sibling of the light refresh
// (lib/light-refresh.ts), with its own switch built the same way, so the two can roll out separately: internal accounts
// get both; DARK_REFRESH_EVERYONE gives every coach this one. When on, <html data-look-dark="refresh"> switches the CSS
// below on, in Dark only (Light keeps the light refresh; with the switch off Dark is exactly today's). The browser
// remembers the answer in the ct-look-dark cookie, a paint hint the server (root layout, worker.ts) reads next to
// ct-theme and ct-look, cleared as soon as the answer is no. Web only: the shared tokens in @caltracker/design-tokens
// (read by the client app) do not change. Pure CSS variables built once per Worker (app/layout.tsx): no extra server
// work per page.

/** Every coach gets the refreshed dark theme (not only internal accounts). Flip to true to roll it out. */
export const DARK_REFRESH_EVERYONE = false;

/** Whether the dark refresh is on for this coach. */
export function darkRefreshOn({ everyone, internal }: { everyone: boolean; internal: boolean }): boolean {
  return everyone || internal;
}

/** The paint-hint cookie: present (value "refresh") while the dark refresh is on for this browser's coach. */
export const DARK_LOOK_COOKIE = 'ct-look-dark';
export const DARK_LOOK_ON = 'refresh';
/** The `<html data-look-dark>` value that switches the dark refresh CSS on. */
export const DARK_LOOK_ATTRIBUTE = 'data-look-dark';

const ONE_YEAR = 60 * 60 * 24 * 365;

/** Whether a ct-look-dark cookie value means the dark refresh is on. */
export function darkLookOnFromCookie(value: string | undefined): boolean {
  return value === DARK_LOOK_ON;
}

/**
 * Every sign-out (the coach's own, Sign out everywhere, a stale or forced one) clears both looks' paint hints: they
 * belong to this coach, so the next one on this browser starts clean.
 */
export function clearLookHints(jar: { delete: (name: string) => unknown }): void {
  jar.delete(LOOK_COOKIE);
  jar.delete(DARK_LOOK_COOKIE);
}

/** The `document.cookie` string that sets (on) or deletes (off) the paint hint. */
export function darkLookCookie(on: boolean): string {
  return on ? `${DARK_LOOK_COOKIE}=${DARK_LOOK_ON}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax` : `${DARK_LOOK_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

/**
 * The sidebar: a hair lighter than the darkest surface, close to the page but distinguishable, with a fine line
 * between sidebar and page. Two tokens so the head coach's final picks are a one-line change each.
 */
export const DARK_SIDEBAR = '#1D1F21';
export const DARK_SIDEBAR_EDGE = '#2C2E30';

/** The palette (Sumi Copper, owner 12 Dec; contrast pairs in packages/design-tokens/test/contrast.test.ts). */
const C = {
  page: colors.dark.bg,
  card: colors.dark.card,
  elevated: '#2C2E30',
  border: colors.dark.divider,
  text2: colors.dark.text2,
  /** Secondary copper: bars, icons, edges and fills only (4.1 : 1 on a card), never small text. */
  copper: '#B8734F',
  /** Primary copper: words (5.3 : 1 on a card, 4.7 on Iron Stone) and fills (Obsidian label 6.1 : 1). */
  copperText: colors.dark.accentText,
  /** Primary buttons. */
  buttonCopper: colors.dark.primary,
  /** Pressed primary (the label turns white, 6.3 : 1). */
  deepCopper: colors.dark.primaryPressed,
  chip: colors.dark.fill,
  /** Field edges and unselected outlined controls (3 : 1 or better on the card). */
  outline: colors.dark.controlEdge,
  /** Selected filters, tabs, days, your chat bubbles: copper 16% over the card, with a copper hairline. */
  selectedTint: colors.dark.selectedTint,
  /** The selected sidebar item. */
  navTint: '#2C2622',
  /** Secondary buttons' subtle edge. */
  buttonEdge: '#4A4D50',
  input: colors.dark.bg,
} as const;

/**
 * DT-1 (dual theme, owner 12 Dec): the shared tokens in @caltracker/design-tokens ARE the new Dark (Sumi Copper) now,
 * so the refresh overrides no theme role any more. Kept as an (empty) map until DT-6 deletes the refresh files.
 */
const ROLES: Partial<Record<ColorToken, string>> = {};

/** Older names that follow a role (as colors.ts resolves them). The sidebar has its own hook (--ctx-sidebar). */
const ALIASES: Partial<Record<ColorToken, ColorToken>> = {
  surface: 'fill',
  border: 'divider',
  borderStrong: 'line',
  inkMuted: 'text2',
};

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/** The dark tokens the refresh changes, with their new value (only those that differ from today's dark value). */
export const DARK_REFRESH_TOKENS: Partial<Record<ColorToken, string>> = Object.fromEntries(
  (Object.keys(colors.dark) as ColorToken[]).flatMap((k) => {
    const value = ROLES[ALIASES[k] ?? k];
    return value && value !== colors.dark[k] ? [[k, value]] : [];
  }),
);

const SHADOW = '0 1px 2px rgba(0, 0, 0, 0.28), 0 8px 20px -14px rgba(0, 0, 0, 0.55)';
const SHADOW_ELEVATED = '0 1px 2px rgba(0, 0, 0, 0.32), 0 12px 28px -16px rgba(0, 0, 0, 0.65)';
/** Dark cards are separated by tone, not borders (owner 12 Dec): the ring is invisible but keeps the shadow stack shape. */
const RING = 'inset 0 0 0 1px transparent';

/**
 * The web-only `--ctx-*` values in Dark. The light refresh's hooks (read as `var(--ctx-name, <today's value>)` all over
 * the CSS modules) get dark values; the hooks after them are new and only the dark refresh defines them.
 */
export const DARK_REFRESH_EXTRA: Record<string, string> = {
  /** Cards: a 1 px hairline (inset, so nothing moves) and a soft, low black shadow. No glow. */
  lift: `${RING}, ${SHADOW}`,
  'lift-soft': SHADOW,
  /** Popovers, dialogs, the bell panel, session cards: the elevated surface with the deeper soft shadow. */
  'lift-elevated': `${RING}, ${SHADOW_ELEVATED}`,
  elevated: C.elevated,
  /** Detail line under a picked day in the Assign day picker: muted text on the copper tint (5.17:1). */
  'selected-detail': C.text2,
  /** Muted text on the done (sage) tint #2F3A33: #A99D91 is 4.46:1 there, this is 5.25:1. */
  'done-muted': '#B9B1A9',
  /** Client Metrics tiles: rounded cards with room inside, like the light refresh (not square ruled boxes). */
  'metric-gap': '12px',
  'metric-rule': '0 solid transparent',
  'metric-pad': '16px',
  'metric-radius': 'var(--ct-radius-card)',
  tile: C.card,
  /** Fields: a near-page fill; their 3 : 1 edge is the `line` token. */
  input: C.input,
  /** Secondary and quiet buttons: a charcoal pill with a subtle edge. */
  'button-bg': C.elevated,
  'button-ring': `inset 0 0 0 1px ${C.buttonEdge}`,
  /** Outline (secondary) buttons get the same subtle edge (new hook; the light refresh keeps the line outline). */
  'button-ring-secondary': `inset 0 0 0 1px ${C.buttonEdge}`,
  avatar: C.elevated,
  'avatar-ring': RING,
  'primary-big': C.buttonCopper,
  /** Training now: the elevated surface instead of the copper gradient. */
  feature: C.elevated,
  'on-feature': colors.dark.text,
  'on-feature2': C.text2,
  'feature-shadow': `${RING}, ${SHADOW_ELEVATED}`,
  'feature-ring': `inset 0 0 0 1px ${C.outline}`,
  'feature-track': C.chip,
  'feature-avatar': C.chip,
  /** Selected nav item: a copper-tinted chip, a copper icon, a light-copper label and no edge bar. */
  'nav-current': C.navTint,
  'nav-current-shadow': 'none',
  'nav-icon': colors.dark.brand,
  'on-page-mark': colors.dark.brand,
  /** The phone tab bar: the sidebar colour with the same fine line along its top edge (a border, not a shadow). */
  'tab-bar': DARK_SIDEBAR,
  'tab-bar-shadow': 'none',
  'tab-bar-edge': DARK_SIDEBAR_EDGE,
  'live-word': C.copperText,
  'live-chip': C.copperText,
  /** Numbers: bold sans instead of the serif (as in the light refresh). */
  'number-family': 'var(--ct-font-sans), system-ui, sans-serif',
  'number-weight': '700',
  /** The count beside a page title (Clients 3): regular sans in the muted colour. */
  'count-family': 'var(--ct-font-sans), system-ui, sans-serif',
  'count-weight': '400',
  // ---- New hooks (dark refresh only) ----
  sidebar: DARK_SIDEBAR,
  'sidebar-edge': DARK_SIDEBAR_EDGE,
  'nav-label': C.copperText,
  'nav-bar': 'transparent',
  /** The Library menu's open page: the same tint as the selected nav item. */
  'sub-current': C.navTint,
  /** Session cards (Home's Today list, the client page's Today card, Clients cards on a phone): elevated. */
  session: C.elevated,
  'session-lift': `${RING}, ${SHADOW_ELEVATED}`,
  /** Selected filters, tabs, chips and rows: the copper tint plus a copper hairline (not a solid fill). */
  'selected-bg': C.selectedTint,
  'selected-edge': colors.dark.brand,
  'selected-ring': `inset 0 0 0 1px ${colors.dark.brand}`,
  /** Unselected outlined controls (filters, toggles, filter menus): the field edge and a muted label. */
  'control-edge': C.outline,
  'control-label': C.text2,
  /** Primary buttons: deep copper when pressed; disabled is a muted chip at full strength (ui.module.css). */
  'primary-pressed': C.deepCopper,
  'disabled-bg': C.chip,
  'disabled-label': C.text2,
  /** On switches: button copper. */
  'switch-on': C.buttonCopper,
  /** The Run an assessment photo: dimmed and a little desaturated. */
  'photo-opacity': '0.55',
  'photo-filter': 'saturate(0.7)',
  /** Secondary buttons that sit on the page or a card (Watch, Message, Remove, Client: All): a quiet edge. The 3 : 1
   * `line` stays for form fields. */
  'quiet-edge': C.buttonEdge,
  /** Unselected Library chips: the same quiet edge. */
  'chip-ring': `inset 0 0 0 1px ${C.buttonEdge}`,
  /** Text fields that are sand-filled today (message and post composers, the period select): the near-page fill. */
  'input-field': C.input,
  'field-ring': `inset 0 0 0 1px ${C.outline}`,
  /** Placeholders: the muted text colour (6.8 : 1 on the field) instead of the browser's grey. */
  placeholder: C.text2,
  /** The open client-page tab's label. */
  'tab-label': C.copperText,
  /** The Run an assessment picture layer, dimmed once more as a whole (sheen at the mockup's level). */
  'photo-layer-opacity': '0.55',
  'photo-layer-filter': 'saturate(0.7)',
  /** The picture card's own edge: a copper hairline and the soft shadow. */
  'photo-card-shadow': `inset 0 0 0 1px rgba(219, 198, 180, 0.14), ${SHADOW}`,
  /** Small copper icons on a chip (pinned forms): copper, not the copper-text colour. */
  'icon-mark': C.copper,
};

/** The dark refresh's declarations (no selector). */
function declarations(): string {
  const tokens = Object.entries(DARK_REFRESH_TOKENS).map(([k, v]) => `--ct-${kebab(k)}:${v};`);
  const extra = Object.entries(DARK_REFRESH_EXTRA).map(([k, v]) => `--ctx-${k}:${v};`);
  return [...tokens, ...extra, '--ct-family-big-number:var(--ctx-number-family);', '--ct-weight-big-number:700;'].join('');
}

const ON = `:root[${DARK_LOOK_ATTRIBUTE}="${DARK_LOOK_ON}"]`;

/**
 * The dark refresh as CSS, after the theme tokens (app/layout.tsx): on under data-look-dark="refresh" in Dark, and in Match
 * my device while the device is dark. Built once per Worker, like the tokens.
 */
export function darkRefreshCss(): string {
  const d = declarations();
  return `${ON}[data-theme="dark"]{${d}}@media (prefers-color-scheme: dark){${ON}[data-theme="system"]{${d}}}`;
}
