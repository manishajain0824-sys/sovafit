import { colors, type ColorToken } from '@caltracker/design-tokens';

// The coach website's light-theme refresh (approved mockup, 3 Dec 2026: sovafit-ops/mockups/coach-light-theme; design
// note docs/superpowers/specs/2026-12-03-coach-light-theme-design.md). Web only: the shared tokens in
// @caltracker/design-tokens (which the client app reads) do not change. Light only: Dark stays exactly as it is.
//
// Who sees it: ONLY internal accounts (the owner, the head coach and the team), from the answer the site already has
// (the coach layout's ANALYTICS_INTERNAL_EMAILS check on the server, public.analytics_internal() on shell pages). When
// on, <html data-look="refresh"> switches the CSS below on, and a coach who never picked an appearance gets Match my
// device instead of Dark. The browser remembers the answer in the ct-look cookie so the next page is painted right
// from its first byte (root layout, worker.ts); it is only a paint hint, cleared as soon as the answer is no.
// - LIGHT_REFRESH_EVERYONE = false gives it to every coach: a one-line web deploy.

/** Every coach gets the refreshed light theme (not only internal accounts). Flip to true to roll it out. */
export const LIGHT_REFRESH_EVERYONE = false;

/** Whether the refresh is on for this coach. */
export function lightRefreshOn({ everyone, internal }: { everyone: boolean; internal: boolean }): boolean {
  return everyone || internal;
}

/** The paint-hint cookie: present (value "refresh") while the refresh is on for this browser's coach. */
export const LOOK_COOKIE = 'ct-look';
export const LOOK_ON = 'refresh';
/** The `<html data-look>` value that switches the refresh CSS on. */
export const LOOK_ATTRIBUTE = 'data-look';

const ONE_YEAR = 60 * 60 * 24 * 365;

/** Whether a ct-look cookie value means the refresh is on. */
export function lookOnFromCookie(value: string | undefined): boolean {
  return value === LOOK_ON;
}

/** The `document.cookie` string that sets (on) or deletes (off) the paint hint. */
export function lookCookie(on: boolean): string {
  return on ? `${LOOK_COOKIE}=${LOOK_ON}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax` : `${LOOK_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

// ---- The palette (light only) ---------------------------------------------------------------------------------------

/**
 * DT-1 (dual theme, owner 12 Dec): the shared tokens in @caltracker/design-tokens ARE the new Light (Sumi Moonstone) now,
 * so the refresh overrides no theme role any more. Kept as an (empty) map until DT-6 deletes the refresh files.
 */
const ROLES: Partial<Record<ColorToken, string>> = {};

/** Older names that follow a role (as colors.ts resolves them). */
const ALIASES: Partial<Record<ColorToken, ColorToken>> = {
  surface: 'fill',
  surfaceSidebar: 'bg',
  border: 'divider',
  ink: 'text',
  inkMuted: 'text2',
};

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/** The tokens the refresh changes, with their new value (only those that differ from today's light value). */
export const REFRESH_TOKENS: Partial<Record<ColorToken, string>> = Object.fromEntries(
  (Object.keys(colors.light) as ColorToken[]).flatMap((k) => {
    const value = ROLES[ALIASES[k] ?? k];
    return value && value !== colors.light[k] ? [[k, value]] : [];
  }),
);

const BROWN = '41, 45, 50';
const DIVIDER = colors.light.divider;

/**
 * New web-only values (`--ctx-*`), defined ONLY while the refresh is on in Light. Every use in the CSS modules reads
 * them as `var(--ctx-name, <today's value>)`, so off (or Dark) is exactly today's value.
 */
export const REFRESH_EXTRA: Record<string, string> = {
  /** Cards: a 1 px divider ring (inset, so nothing moves) and a soft two-layer brown shadow. */
  lift: `inset 0 0 0 1px ${DIVIDER}, 0 1px 2px rgba(${BROWN}, 0.05), 0 6px 16px -8px rgba(${BROWN}, 0.14)`,
  /** The same shadow without the ring, for cards that already draw their own 1 px border. */
  'lift-soft': `0 1px 2px rgba(${BROWN}, 0.05), 0 6px 16px -8px rgba(${BROWN}, 0.14)`,
  /** Popovers, dialogs, the bell panel: the white elevated card with the larger soft shadow. */
  'lift-elevated': `inset 0 0 0 1px ${DIVIDER}, 0 1px 2px rgba(${BROWN}, 0.06), 0 12px 26px -12px rgba(${BROWN}, 0.22)`,
  elevated: '#FFFFFF',
  /** Metrics tiles (bordered, transparent today) move onto the card colour. */
  tile: colors.light.card,
  /** Metric rows on a phone: lifted cards with a gap instead of ruled rows. */
  'metric-gap': '12px',
  'metric-rule': '0 solid transparent',
  'metric-pad': '16px',
  'metric-radius': 'var(--ct-radius-card)',
  /** Text fields and search boxes. */
  input: '#FFFFFF',
  /** Secondary and quiet buttons: a white pill, the 4.2 : 1 line outline and a small lift (never floating). */
  'button-bg': '#FFFFFF',
  'button-ring': `inset 0 0 0 1px ${colors.light.line}, 0 1px 2px rgba(${BROWN}, 0.06)`,
  /** Initials circles that sit on the page (sidebar Profile, the client page header): white with a hairline ring. */
  avatar: '#FFFFFF',
  'avatar-ring': `inset 0 0 0 1px ${DIVIDER}`,
  /** The page's one big button: Deep Slate (white label 6.3 : 1), 19 px bold label. */
  'primary-big': colors.light.primary,
  'size-big-button': '19px',
  'weight-big-button': '800',
  /** The charcoal feature card (Training now). */
  feature: '#292D32',
  'on-feature': '#F0F0ED',
  'on-feature2': '#B9BEC2',
  'feature-shadow': '0 2px 4px rgba(41, 45, 50, 0.1), 0 12px 24px -14px rgba(41, 45, 50, 0.3)',
  'feature-ring': 'inset 0 0 0 1.5px rgba(240, 240, 237, 0.55)',
  'feature-track': 'rgba(240, 240, 237, 0.16)',
  'feature-avatar': '#3A3F45',
  /** Selected nav item: a white chip, a Slate icon (4.3 : 1) and a Deep Slate bar on the page (5.5 : 1). */
  'nav-current': '#FFFFFF',
  'nav-current-shadow': `0 1px 2px rgba(${BROWN}, 0.05), 0 6px 16px -8px rgba(${BROWN}, 0.14)`,
  'nav-icon': colors.light.brand,
  /** Bars and underlines that sit on the page (nav bar, open tab): Deep Slate. */
  'on-page-mark': colors.light.accentText,
  /** The phone tab bar sits on the card colour. */
  'tab-bar': colors.light.card,
  'tab-bar-shadow': `0 -6px 18px -12px rgba(${BROWN}, 0.18)`,
  /** "Training now" as a word on Clients (was the error red, which read like "Missed"). */
  'live-word': colors.light.accentText,
  /** The Live chip's text on its tint (5.0 : 1; burnt orange is only 4.5 there). */
  'live-chip': colors.light.accentText,
  /** Numbers: bold sans instead of the serif. */
  'number-family': 'var(--ct-font-sans), system-ui, sans-serif',
  'number-weight': '700',
};

/** The refresh's declarations (no selector). */
function declarations(): string {
  const tokens = Object.entries(REFRESH_TOKENS).map(([k, v]) => `--ct-${kebab(k)}:${v};`);
  const extra = Object.entries(REFRESH_EXTRA).map(([k, v]) => `--ctx-${k}:${v};`);
  // Big numbers (stat tiles, metric values) move from the serif to bold sans.
  return [...tokens, ...extra, '--ct-family-big-number:var(--ctx-number-family);', '--ct-weight-big-number:700;'].join('');
}

const ON = `:root[${LOOK_ATTRIBUTE}="${LOOK_ON}"]`;

/**
 * The refresh as CSS, after the theme tokens (app/layout.tsx): on under data-look="refresh" in Light, and in Match my
 * device while the device is light. Built once per Worker, like the tokens.
 */
export function lightRefreshCss(): string {
  const d = declarations();
  return `${ON}[data-theme="light"]{${d}}@media (prefers-color-scheme: light){${ON}[data-theme="system"]{${d}}}`;
}
