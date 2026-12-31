import { colors } from '@caltracker/design-tokens';
import { REFRESH_EXTRA_DARK } from './dark-refresh';

/** The glass lens's fill (drawing of 31 Dec): the bar colour with 7 % of the accent mark (#RRGGBB in, #RRGGBB out). */
export function lensFill(bar: string, mark: string): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  const mix = [0, 1, 2].map((i) => Math.round(ch(bar, i) * 0.93 + ch(mark, i) * 0.07));
  return `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/**
 * The tint of Apple's glass in the tab bar's drag bubble (components/glass-tab-bar.tsx): the lens fill at 55 %, so the
 * glass still shows (the drawing's lens is opaque; Apple's material is judged on a phone). Light bar: the card colour;
 * Dark: the bar's tonal step.
 */
export const TAB_LENS_TINT = {
  light: `${lensFill(colors.light.card, colors.light.brand)}8C`,
  dark: `${lensFill(REFRESH_EXTRA_DARK.tabBar, colors.dark.brand)}8C`,
} as const;
