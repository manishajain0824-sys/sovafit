import { DynamicColorIOS, type ColorValue } from 'react-native';
import { pinnedPair, type Pin } from './pin-colors';

type Pair = { light: string; dark: string };
type Dynamic = { dynamic: { light: ColorValue; dark: ColorValue } };

/** Every colour made here, with its own light and dark values (so a pin can be undone). */
const made: Array<{ color: Dynamic; pair: Pair }> = [];

/**
 * One colour for both themes: iOS picks the light or dark value from the screen's current appearance, so the whole
 * app switches at once when the phone (or the Appearance setting) changes, StyleSheets included.
 */
export function dynamicColor(light: string, dark: string): ColorValue {
  const color = DynamicColorIOS({ light, dark }) as unknown as Dynamic;
  made.push({ color, pair: { light, dark } });
  return color as unknown as ColorValue;
}

/**
 * With the in-app Light or Dark choice on a phone set the other way, iOS resolved some colours on re-render (per-side
 * borders: a row's divider) against the PHONE's appearance, so Light showed Dark's dark dividers (build 13 review).
 * Pinning makes both halves of every colour the chosen theme's value, so whatever iOS resolves against is right;
 * null (Match my phone) puts the real pairs back. Colours are shared objects, so StyleSheets made at load follow.
 */
export function pinDynamicColors(pin: Pin): void {
  for (const { color, pair } of made) {
    const next = pinnedPair(pair, pin);
    try {
      color.dynamic.light = next.light;
      color.dynamic.dark = next.dark;
    } catch {
      // A frozen colour (never in practice): it keeps following the phone.
    }
  }
}
