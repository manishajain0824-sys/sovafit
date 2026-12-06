import { DynamicColorIOS, type ColorValue } from 'react-native';
import { pinnedPair, type Pin } from './pin-colors';

type Pair = { light: string; dark: string };
type Dynamic = { dynamic: { light: ColorValue; dark: ColorValue } };

/** Every colour made here, with its own light and dark values (so a pin can be undone) and its refreshed values. */
const made: Array<{ color: Dynamic; pair: Pair; refreshLight?: string; refreshDark?: string }> = [];

/** The pin in force and whether the light-theme and dark-theme refreshes are on (see setRefreshColors). */
let pin: Pin = null;
let refresh = false;
let darkRefresh = false;

/** A colour's halves with the refreshes in force (each half changes only while its own refresh is on). */
function refreshed(pair: Pair, refreshLight?: string, refreshDark?: string): Pair {
  return {
    light: refresh && refreshLight !== undefined ? refreshLight : pair.light,
    dark: darkRefresh && refreshDark !== undefined ? refreshDark : pair.dark,
  };
}

/**
 * One colour for both themes: iOS picks the light or dark value from the screen's current appearance, so the whole
 * app switches at once when the phone (or the Appearance setting) changes, StyleSheets included. `refreshLight` is
 * this colour's value in the light-theme refresh (light-refresh.ts), used only while that is on; `refreshDark` its value
 * in the dark-theme refresh (dark-refresh.ts), likewise.
 */
export function dynamicColor(light: string, dark: string, refreshLight?: string, refreshDark?: string): ColorValue {
  const p = pinnedPair(refreshed({ light, dark }, refreshLight, refreshDark), pin);
  const color = DynamicColorIOS({ light: p.light, dark: p.dark }) as unknown as Dynamic;
  made.push({ color, pair: { light, dark }, refreshLight, refreshDark });
  return color as unknown as ColorValue;
}

/** Writes every colour's halves from its pair, the refresh and the pin. Colours are shared objects (StyleSheets follow). */
function restyle(): void {
  for (const { color, pair, refreshLight, refreshDark } of made) {
    const next = pinnedPair(refreshed(pair, refreshLight, refreshDark), pin);
    try {
      color.dynamic.light = next.light;
      color.dynamic.dark = next.dark;
    } catch {
      // A frozen colour (never in practice): it keeps following the phone.
    }
  }
}

/**
 * With the in-app Light or Dark choice on a phone set the other way, iOS resolved some colours on re-render (per-side
 * borders: a row's divider) against the PHONE's appearance, so Light showed Dark's dark dividers (build 13 review).
 * Pinning makes both halves of every colour the chosen theme's value, so whatever iOS resolves against is right;
 * null (Match my phone) puts the real pairs back. Colours are shared objects, so StyleSheets made at load follow.
 */
export function pinDynamicColors(next: Pin): void {
  pin = next;
  restyle();
}

/**
 * The light-theme refresh (light-refresh.ts): on, every colour's light half becomes its refreshed value (dark halves
 * never change); off puts today's light values back. Same in-place change as the pin, so the caller redraws the screens.
 */
export function setRefreshColors(on: boolean): void {
  if (on === refresh) return;
  refresh = on;
  restyle();
}

/**
 * The dark-theme refresh (dark-refresh.ts): on, every colour's dark half becomes its refreshed value (light halves
 * never change); off puts today's dark values back. Same in-place change as the pin, so the caller redraws the screens.
 */
export function setDarkRefreshColors(on: boolean): void {
  if (on === darkRefresh) return;
  darkRefresh = on;
  restyle();
}
