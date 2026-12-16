import { colors, type ColorToken } from '@caltracker/design-tokens';
import { useSyncExternalStore } from 'react';
import type { ViewStyle } from 'react-native';
import { setRefreshColors } from './dynamic-color';

// The client app's light-theme refresh (approved mockup, 3 Dec 2026: sovafit-ops/mockups/light-theme-refresh).
// Client app only: the shared tokens in @caltracker/design-tokens (which the coach website reads) do not change.
// Light only: every dark value stays as it is. Switched by lib/light-theme-flag.ts (internal accounts first).

/**
 * DT-1 (dual theme, owner 12 Dec): the shared tokens in @caltracker/design-tokens ARE the new Light (Sumi Moonstone) now,
 * so the refresh overrides no theme role any more. Kept as an (empty) map until DT-6 deletes the refresh files.
 */
const ROLES: Partial<Record<ColorToken, string>> = {};

/** Today's light value of a token's role for the aliases (border = divider…), as colors.ts resolves them. */
const ALIASES: Partial<Record<ColorToken, ColorToken>> = {
  surface: 'fill',
  surfaceSidebar: 'bg',
  border: 'divider',
  borderStrong: 'line',
  ink: 'text',
  inkMuted: 'text2',
};

/** Every colour token's value in the refreshed light theme (aliases follow their role). */
export const REFRESH_LIGHT: Record<ColorToken, string> = Object.fromEntries(
  (Object.keys(colors.light) as ColorToken[]).map((k) => {
    const role = ALIASES[k] ?? k;
    return [k, ROLES[role] ?? colors.light[k]];
  }),
) as Record<ColorToken, string>;

/** The refresh's values that are not theme tokens (theme.ts turns them into colours that are today's value when off). */
export const REFRESH_EXTRA = {
  /** Key cards (today's workout, day tiles, the done card, secondary buttons, inputs): Soft Ivory. */
  elevated: '#FFFFFF',
  /** Each screen's feature card (Strength on You, the food total on Food): Sumi Charcoal. */
  feature: '#292D32',
  /** Moonstone on the feature card (11.7 : 1). */
  onFeature: '#F0F0ED',
  /** Muted text on the feature card (6.6 : 1). */
  onFeature2: '#B9BEC2',
  /** Accent words on the feature card: the light slate (5.3 : 1). */
  orangeOnFeature: '#9DB2C6',
  /** Progress tracks and bar backgrounds. */
  track: '#DCE2E6',
  /** Secondary button outline (3.5 : 1 on white, so it still reads as a button). */
  outline: '#7E8A96',
  /** The date over Today's sky photo. */
  heroDate: '#41464B',
  /** Small accent buttons (+ Add meal, + Log, Undo): Deep Slate fill, white label 6.3 : 1. */
  smallPrimary: '#4E6275',
} as const;

/** Today's light page colour and the refresh's, as "r, g, b" for gradients that fade into the page. */
export const PAGE_RGB = { today: '243, 233, 222', refresh: '240, 240, 237' } as const;

// ---- Lift: the cards' 1 px border and soft, low shadow (never floating-button shadows) ----------------------------

export type LiftKind = 'card' | 'elevated' | 'feature' | 'button' | 'tabBar' | 'outline' | 'segment';

const BROWN = '41, 45, 50';
const LIFT: Record<LiftKind, ViewStyle> = {
  card: { borderWidth: 1, borderColor: colors.light.divider, boxShadow: `0px 1px 2px rgba(${BROWN}, 0.05), 0px 6px 16px -8px rgba(${BROWN}, 0.14)` },
  elevated: { borderWidth: 1, borderColor: colors.light.divider, boxShadow: `0px 1px 2px rgba(${BROWN}, 0.06), 0px 12px 26px -12px rgba(${BROWN}, 0.22)` },
  feature: { borderWidth: 1, borderColor: REFRESH_EXTRA.feature, boxShadow: '0px 2px 4px rgba(41, 45, 50, 0.1), 0px 12px 24px -14px rgba(41, 45, 50, 0.3)' },
  button: { borderWidth: 1, borderColor: REFRESH_EXTRA.outline, boxShadow: `0px 1px 2px rgba(${BROWN}, 0.06), 0px 4px 10px -6px rgba(${BROWN}, 0.18)` },
  /** Small quiet controls (round ×/‹ buttons, History/Notes, Skip): a 1 px hairline only, no shadow. */
  outline: { borderWidth: 1, borderColor: colors.light.divider },
  /** A segmented control's selected segment: hairline and a small shadow, so white reads on the card-coloured track. */
  segment: { borderWidth: 1, borderColor: colors.light.divider, boxShadow: `0px 1px 3px rgba(${BROWN}, 0.18)` },
  tabBar: { borderTopWidth: 1, borderTopColor: colors.light.divider, boxShadow: `0px -6px 18px -12px rgba(${BROWN}, 0.18)` },
};

/** A card's lift while the refresh is on (`on`: refresh AND Light); null otherwise, so the view is exactly as before. */
export function liftStyle(kind: LiftKind, on: boolean): ViewStyle | null {
  return on ? LIFT[kind] : null;
}

/** White on bright orange is only for large text (3.5 : 1): primary button labels are 19 pt bold while the refresh is on. */
export const BIG_LABEL_SIZE = 19;

// ---- Whether the refresh is on (the gate's answer; Light/Dark is checked by useTheme) ----------------------------

let refreshOn = false;
const listeners = new Set<() => void>();

/**
 * Turns the refresh on or off: rewrites the light half of every theme colour (dynamic-color, iOS) and tells every
 * screen. Returns whether anything changed, so the caller can redraw the screens already drawn (useAppearanceKey).
 */
export function setLightRefresh(on: boolean): boolean {
  if (on === refreshOn) return false;
  refreshOn = on;
  setRefreshColors(on);
  listeners.forEach((l) => l());
  return true;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether the refresh's gate is on now (in Light AND Dark; useTheme().refresh also needs Light). */
export function useLightRefreshOn(): boolean {
  return useSyncExternalStore(subscribe, () => refreshOn);
}
