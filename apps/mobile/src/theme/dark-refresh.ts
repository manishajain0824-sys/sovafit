import { colors, type ColorToken } from '@caltracker/design-tokens';
import { useSyncExternalStore } from 'react';
import type { ViewStyle } from 'react-native';
import { setDarkRefreshColors } from './dynamic-color';
import type { LiftKind } from './light-refresh';

// The client app's dark-theme refresh (approved mockup, head coach, 3 Dec 2026: sovafit-ops/mockups/coach-dark-theme,
// client-app section). The sister of light-refresh.ts: Dark only (every light value stays as it is), client app only
// (the shared tokens in @caltracker/design-tokens, which the coach website reads, do not change). Switched by
// lib/dark-theme-flag.ts (internal accounts first).

/**
 * DT-1 (dual theme, owner 12 Dec): the shared tokens in @caltracker/design-tokens ARE the new Dark (Sumi Copper) now,
 * so the refresh overrides no theme role any more. Kept as an (empty) map until DT-6 deletes the refresh files.
 */
const ROLES: Partial<Record<ColorToken, string>> = {};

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
  /** Key cards (today's workout, the done card), sheets and menus: Iron Stone, one tonal step above the card. */
  elevated: '#2C2E30',
  /** Each screen's feature card: Iron Stone. */
  feature: '#2C2E30',
  /** Warm Sand on the feature card (8.3 : 1). */
  onFeature: '#DBC6B4',
  /** Muted text on the feature card (5.2 : 1). */
  onFeature2: '#A79F97',
  /** Copper words on the feature card (4.7 : 1). */
  orangeOnFeature: '#E27D3D',
  /** Progress tracks and bar backgrounds. */
  track: '#3A3D40',
  /** Secondary button edge (decorative: the label carries the button). */
  outline: '#4A4D50',
  /** Secondary pills (Swap, Preview, History, Skip). */
  pill: '#2C2E30',
  /** Text fields and set boxes: the page colour inside the 3 : 1 field edge, so fields stay findable. */
  input: '#17191B',
  /** Small copper buttons (+ Log, Undo, Next): copper fill, Obsidian label 6.1 : 1. */
  smallPrimary: '#E27D3D',
  /** Primary buttons while pressed: Deep Copper, the label swaps to white (6.3 : 1). */
  primaryPressed: '#8E5030',
  /** The tab bar: one tonal step above the page. */
  tabBar: '#1D1F21',
  /** A selected chip, tab, day or segment: copper 16% over the card (Warm Sand label 8.5 : 1) … */
  selectedTint: '#42332B',
  /** … with a copper hairline. */
  selectedEdge: '#E27D3D',
  /** The feature card's copper hairline. */
  copperEdge: 'rgba(226, 125, 61, 0.45)',
  /** A disabled primary button: Iron Stone with the muted label. */
  disabled: '#2C2E30',
} as const;

/** The text caret and selection colour (a mark, never text): the copper. */
export const DARK_CARET = '#E27D3D';

/** The dark page colour, as "r, g, b" for gradients that fade into the page. */
export const DARK_PAGE_RGB = '23, 25, 27';
/** The elevated charcoal as "r, g, b" (the fade over the plate photo on Today's workout card). */
export const DARK_ELEVATED_RGB = '44, 46, 48';

// ---- Lift: the cards' 1 px border and soft, low black shadow (no glow) ---------------------------------------------

const SHADOW = '0px 1px 2px rgba(0, 0, 0, 0.28), 0px 8px 20px -14px rgba(0, 0, 0, 0.55)';
const DIVIDER = colors.dark.divider;
const SHADOW_ELEVATED = '0px 1px 2px rgba(0, 0, 0, 0.32), 0px 12px 28px -16px rgba(0, 0, 0, 0.65)';
const LIFT: Record<LiftKind, ViewStyle> = {
  card: { borderWidth: 1, borderColor: 'transparent', boxShadow: SHADOW },
  elevated: { borderWidth: 1, borderColor: 'transparent', boxShadow: SHADOW_ELEVATED },
  feature: { borderWidth: 1, borderColor: REFRESH_EXTRA_DARK.copperEdge, boxShadow: SHADOW_ELEVATED },
  button: { borderWidth: 1, borderColor: REFRESH_EXTRA_DARK.outline },
  outline: { borderWidth: 1, borderColor: DIVIDER },
  /** A segmented control's selected segment: the copper hairline. */
  segment: { borderWidth: 1, borderColor: REFRESH_EXTRA_DARK.selectedEdge },
  tabBar: { borderTopWidth: 1, borderTopColor: DIVIDER },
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
