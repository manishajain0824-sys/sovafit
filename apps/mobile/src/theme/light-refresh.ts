import { colors, type ColorToken } from '@caltracker/design-tokens';
import { useSyncExternalStore } from 'react';
import type { ViewStyle } from 'react-native';
import { setRefreshColors } from './dynamic-color';

// The client app's light-theme refresh (approved mockup, 3 Dec 2026: sovafit-ops/mockups/light-theme-refresh).
// Client app only: the shared tokens in @caltracker/design-tokens (which the coach website reads) do not change.
// Light only: every dark value stays as it is. Switched by lib/light-theme-flag.ts (internal accounts first).

/** The refresh's theme roles that differ from today's light values. Everything else keeps today's light value. */
const ROLES: Partial<Record<ColorToken, string>> = {
  bg: '#F1E7DC',
  card: '#FFFCF7',
  // Muscle chips, segment tracks, quiet fills: a lighter sand with dark text (14.8 : 1).
  fill: '#F3E8DC',
  text: '#171717',
  text2: '#71665D',
  // Every orange WORD (links, + Add, the selected tab label, labels): the deep burnt orange (5.6 : 1 on the card).
  copperText: '#A84920',
  // Bright orange: fills, primary buttons, progress, icons and the selected tab icon only. Never text (3.4 : 1).
  primary: '#D96828',
  brand: '#D96828',
  meter: '#D96828',
  onPrimary: '#FFFFFF',
  divider: '#E5D7C9',
  selected: '#191A19',
  onSelected: '#FFFCF7',
  // The You tab's "This week" copper gradient becomes a plain card (its insets are sand).
  heroStart: '#FFFCF7',
  heroEnd: '#FFFCF7',
  heroGlow: '#FFFCF7',
  photoCard: '#191A19',
  photoPrimary: '#D96828',
  onPhotoPrimary: '#FFFFFF',
};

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
  /** Key cards (today's workout, day tiles, the done card, secondary buttons, inputs): pure white. */
  elevated: '#FFFFFF',
  /** Each screen's charcoal feature card (Strength on You, the food total on Food). */
  feature: '#191A19',
  /** Cream on the feature card (17.1 : 1). */
  onFeature: '#FFFCF7',
  /** Muted text on the feature card (7.7 : 1). */
  onFeature2: '#B5ABA1',
  /** Orange labels on the feature card (7.0 : 1). */
  orangeOnFeature: '#EE8A4C',
  /** Progress tracks and bar backgrounds. */
  track: '#E2CFBD',
  /** Secondary button outline (3.9 : 1 on white, so it still reads as a button). */
  outline: '#8A7E73',
  /** The date over Today's sky photo: secondary text is only 4.4 : 1 there, this is 6.2 : 1. */
  heroDate: '#5C524A',
  /** Small orange buttons (+ Add meal, + Log, Undo): burnt fill, white label 5.8 : 1. */
  smallPrimary: '#A84920',
} as const;

/** Today's light page colour and the refresh's, as "r, g, b" for gradients that fade into the page. */
export const PAGE_RGB = { today: '243, 233, 222', refresh: '241, 231, 220' } as const;

// ---- Lift: the cards' 1 px border and soft, low shadow (never floating-button shadows) ----------------------------

export type LiftKind = 'card' | 'elevated' | 'feature' | 'button' | 'tabBar' | 'outline' | 'segment';

const BROWN = '74, 48, 24';
const LIFT: Record<LiftKind, ViewStyle> = {
  card: { borderWidth: 1, borderColor: ROLES.divider, boxShadow: `0px 1px 2px rgba(${BROWN}, 0.05), 0px 6px 16px -8px rgba(${BROWN}, 0.14)` },
  elevated: { borderWidth: 1, borderColor: ROLES.divider, boxShadow: `0px 1px 2px rgba(${BROWN}, 0.06), 0px 12px 26px -12px rgba(${BROWN}, 0.22)` },
  feature: { borderWidth: 1, borderColor: REFRESH_EXTRA.feature, boxShadow: '0px 2px 4px rgba(25, 26, 25, 0.1), 0px 12px 24px -14px rgba(25, 26, 25, 0.3)' },
  button: { borderWidth: 1, borderColor: REFRESH_EXTRA.outline, boxShadow: `0px 1px 2px rgba(${BROWN}, 0.06), 0px 4px 10px -6px rgba(${BROWN}, 0.18)` },
  /** Small quiet controls (round ×/‹ buttons, History/Notes, Skip): a 1 px hairline only, no shadow. */
  outline: { borderWidth: 1, borderColor: ROLES.divider },
  /** A segmented control's selected segment: hairline and a small shadow, so white reads on the card-coloured track. */
  segment: { borderWidth: 1, borderColor: ROLES.divider, boxShadow: `0px 1px 3px rgba(${BROWN}, 0.18)` },
  tabBar: { borderTopWidth: 1, borderTopColor: ROLES.divider, boxShadow: `0px -6px 18px -12px rgba(${BROWN}, 0.18)` },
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
