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
// - LIGHT_REFRESH_EVERYONE = true gives it to every coach: a one-line web deploy.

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

/** Theme roles whose light value changes (contrast table in the mockup). Everything else keeps today's value. */
const ROLES: Partial<Record<ColorToken, string>> = {
  bg: '#F1E7DC',
  card: '#FFFCF7',
  fill: '#F3E8DC',
  text2: '#71665D',
  // Every orange word: burnt orange (5.6 : 1 on the card, 4.7 on the page).
  copperText: '#A84920',
  // 16 px buttons, badges: burnt orange with a white label (5.8 : 1). The one big button per page is --ctx-primary-big.
  primary: '#A84920',
  // Bright orange: bars, dots, outlines and chart lines on cards. Never text (3.4 : 1).
  brand: '#D96828',
  meter: '#D96828',
  divider: '#E5D7C9',
  selected: '#191A19',
  onSelected: '#FFFCF7',
  mine: '#F6E3D3',
  // The copper hero gradients go flat white (the client Today card is the elevated white card).
  heroStart: '#FFFFFF',
  heroEnd: '#FFFFFF',
  heroGlow: '#FFFFFF',
  // Home's photo card joins the charcoal feature colour; its button is the page's big orange button.
  photoCard: '#191A19',
  photoPrimary: '#D96828',
  onPhotoPrimary: '#FFFFFF',
};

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

const BROWN = '74, 48, 24';
const DIVIDER = ROLES.divider;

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
  tile: ROLES.card!,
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
  /** The page's one big button: bright orange, 19 px bold label (white on it is 3.5 : 1, large text only). */
  'primary-big': '#D96828',
  'size-big-button': '19px',
  'weight-big-button': '800',
  /** The charcoal feature card (Training now). */
  feature: '#191A19',
  'on-feature': '#FFFCF7',
  'on-feature2': '#B5ABA1',
  'feature-shadow': '0 2px 4px rgba(25, 26, 25, 0.1), 0 12px 24px -14px rgba(25, 26, 25, 0.3)',
  'feature-ring': 'inset 0 0 0 1.5px rgba(255, 252, 247, 0.55)',
  'feature-track': 'rgba(255, 252, 247, 0.16)',
  'feature-avatar': '#2C2B29',
  /** Selected nav item: a white chip, a bright-orange icon (3.5 : 1) and a burnt-orange bar on the page (4.7 : 1). */
  'nav-current': '#FFFFFF',
  'nav-current-shadow': `0 1px 2px rgba(${BROWN}, 0.05), 0 6px 16px -8px rgba(${BROWN}, 0.14)`,
  'nav-icon': '#D96828',
  /** Bars and underlines that sit on the page (nav bar, open tab): burnt orange. */
  'on-page-mark': '#A84920',
  /** The phone tab bar sits on the card colour, so its bright-orange icon and bar reach 3.4 : 1. */
  'tab-bar': ROLES.card!,
  'tab-bar-shadow': `0 -6px 18px -12px rgba(${BROWN}, 0.18)`,
  /** "Training now" as a word on Clients (was the error red, which read like "Missed"). */
  'live-word': '#A84920',
  /** The Live chip's text on its tint (5.0 : 1; burnt orange is only 4.5 there). */
  'live-chip': '#9E431C',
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
