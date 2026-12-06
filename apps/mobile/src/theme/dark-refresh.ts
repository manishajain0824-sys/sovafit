import { colors, type ColorToken } from '@caltracker/design-tokens';
import { useSyncExternalStore } from 'react';
import type { ViewStyle } from 'react-native';
import { setDarkRefreshColors } from './dynamic-color';
import type { LiftKind } from './light-refresh';

// The client app's dark-theme refresh (approved mockup, head coach, 3 Dec 2026: sovafit-ops/mockups/coach-dark-theme,
// client-app section). The sister of light-refresh.ts: Dark only (every light value stays as it is), client app only
// (the shared tokens in @caltracker/design-tokens, which the coach website reads, do not change). Switched by
// lib/dark-theme-flag.ts (internal accounts first).

/** The refresh's dark theme roles that differ from today's dark values. Everything else keeps today's dark value. */
const ROLES: Partial<Record<ColorToken, string>> = {
  // One step darker page; standard cards a warm charcoal, set apart by the 1 px hairline (the card is 1.1 : 1 on it).
  bg: '#121211',
  card: '#201E1C',
  // Chips, segment tracks, quiet fills.
  fill: '#332E2A',
  text2: '#A99D91',
  // "Button copper": light label 4.6 : 1 at any size; the fill is 3.4 : 1 on the page. Never text (3.0 : 1 on the card).
  primary: '#9A5835',
  onPrimary: '#F3E9DE',
  divider: '#39332E',
  // Field edges: 3.8 : 1 on the page, 3.4 : 1 on the card.
  line: '#7A6E63',
  // The You tab's "This week" copper gradient becomes a plain card (its insets are the elevated charcoal).
  heroStart: '#201E1C',
  heroEnd: '#201E1C',
  heroGlow: '#201E1C',
  // The charcoal feature card would vanish on the darker page: it is the elevated surface with a copper hairline.
  photoCard: '#292522',
  photoPrimary: '#9A5835',
  onPhotoPrimary: '#F3E9DE',
  // Kept: text #F3E9DE, copperText #D49A73 (every copper word), brand and meter #B8734F (icons, bars, edges only),
  // selected (screens that show a selected chip use chipOnFill/chipOnEdge/chipOnText), mine #4A3528, Done green, the
  // warning, error and info colours, the exercise colours and the body map.
};

/** Today's dark value of a token's role for the aliases (border = divider…), as colors.ts resolves them. */
const ALIASES: Partial<Record<ColorToken, ColorToken>> = {
  surface: 'fill',
  surfaceSidebar: 'bg',
  border: 'divider',
  borderStrong: 'line',
  ink: 'text',
  inkMuted: 'text2',
};

/** Every colour token's value in the refreshed dark theme (aliases follow their role). */
export const REFRESH_DARK: Record<ColorToken, string> = Object.fromEntries(
  (Object.keys(colors.dark) as ColorToken[]).map((k) => {
    const role = ALIASES[k] ?? k;
    return [k, ROLES[role] ?? colors.dark[k]];
  }),
) as Record<ColorToken, string>;

/** The dark refresh's values that are not theme tokens (theme.ts turns them into colours that are today's value when off). */
export const REFRESH_EXTRA_DARK = {
  /** Key cards (today's workout, the done card), sheets and menus: the elevated charcoal. */
  elevated: '#292522',
  /** Each screen's feature card (Today's workout, the food total): the elevated charcoal with a copper hairline. */
  feature: '#292522',
  /** Light text on the feature card (12.7 : 1). */
  onFeature: '#F3E9DE',
  /** Muted text on the feature card (5.7 : 1). */
  onFeature2: '#A99D91',
  /** Copper words on the feature card: the light copper (6.3 : 1). */
  orangeOnFeature: '#D49A73',
  /** Progress tracks and bar backgrounds. */
  track: '#3A3430',
  /** Secondary button edge (decorative: the label carries the button). */
  outline: '#4A423B',
  /** Secondary pills (Swap, Preview, History, Skip): the chip charcoal, so they read on the page, cards and sheets. */
  pill: '#332E2A',
  /** Text fields and set boxes: a near-page fill inside the 3 : 1 field edge, so fields stay findable. */
  input: '#171615',
  /** Small copper buttons (+ Log, Undo, Next): button copper (light label 4.6 : 1). */
  smallPrimary: '#9A5835',
  /** Primary buttons while pressed: deep copper (light label 5.3 : 1). */
  primaryPressed: '#8E5030',
  /** The tab bar: the darkest surface. */
  tabBar: '#0D0D0C',
  /** A selected chip, tab, day or segment: a restrained copper tint (light label 11.4 : 1) … */
  selectedTint: '#3A2A20',
  /** … with a copper hairline (brand: an edge, never text). */
  selectedEdge: '#B8734F',
  /** The feature card's copper hairline. */
  copperEdge: 'rgba(184, 115, 79, 0.45)',
  /** A disabled primary button (Send with an empty field): the chip charcoal with a muted label. */
  disabled: '#332E2A',
} as const;

/** The text caret and selection colour (a mark, never text): the copper. */
export const DARK_CARET = '#B8734F';

/** The refreshed dark page colour, as "r, g, b" for gradients that fade into the page (today's is 23, 23, 23). */
export const DARK_PAGE_RGB = '18, 18, 17';
/** The elevated charcoal as "r, g, b" (the fade over the plate photo on Today's workout card). */
export const DARK_ELEVATED_RGB = '41, 37, 34';

// ---- Lift: the cards' 1 px border and soft, low black shadow (no glow) ---------------------------------------------

const SHADOW = '0px 1px 2px rgba(0, 0, 0, 0.28), 0px 8px 20px -14px rgba(0, 0, 0, 0.55)';
const SHADOW_ELEVATED = '0px 1px 2px rgba(0, 0, 0, 0.32), 0px 12px 28px -16px rgba(0, 0, 0, 0.65)';
const LIFT: Record<LiftKind, ViewStyle> = {
  card: { borderWidth: 1, borderColor: ROLES.divider, boxShadow: SHADOW },
  elevated: { borderWidth: 1, borderColor: ROLES.divider, boxShadow: SHADOW_ELEVATED },
  feature: { borderWidth: 1, borderColor: REFRESH_EXTRA_DARK.copperEdge, boxShadow: SHADOW_ELEVATED },
  button: { borderWidth: 1, borderColor: REFRESH_EXTRA_DARK.outline },
  outline: { borderWidth: 1, borderColor: ROLES.divider },
  /** A segmented control's selected segment: the copper hairline. */
  segment: { borderWidth: 1, borderColor: REFRESH_EXTRA_DARK.selectedEdge },
  tabBar: { borderTopWidth: 1, borderTopColor: ROLES.divider },
};

/** A card's lift while the dark refresh is on (`on`: dark refresh AND Dark); null otherwise. */
export function darkLiftStyle(kind: LiftKind, on: boolean): ViewStyle | null {
  return on ? LIFT[kind] : null;
}

// ---- Whether the dark refresh is on (the gate's answer; Light/Dark is checked by useTheme) ---------------------------

let refreshOn = false;
const listeners = new Set<() => void>();

/**
 * Turns the dark refresh on or off: rewrites the dark half of every theme colour (dynamic-color, iOS) and tells every
 * screen. Returns whether anything changed, so the caller can redraw the screens already drawn (redrawScreens).
 */
export function setDarkRefresh(on: boolean): boolean {
  if (on === refreshOn) return false;
  refreshOn = on;
  setDarkRefreshColors(on);
  listeners.forEach((l) => l());
  return true;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether the dark refresh's gate is on now (in Light AND Dark; useTheme().darkRefresh also needs Dark). */
export function useDarkRefreshOn(): boolean {
  return useSyncExternalStore(subscribe, () => refreshOn);
}
