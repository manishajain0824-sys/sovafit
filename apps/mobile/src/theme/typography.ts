import { typeScale, type TypeRole } from '@caltracker/design-tokens';
import type { TextStyle } from 'react-native';
import { fontFamilyFor, type FontFamilyName } from './fonts';
import { palette, type Device } from './theme';

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The light-theme refresh (light-refresh.ts) speaks numbers and data in the bold sans: bigNumber moves from the serif
 * to Bricolage 800. Screen titles, the greeting, sheet titles, workout titles and achievements stay in the serif.
 */
function familyFor(role: TypeRole, refresh: boolean): FontFamilyName {
  const t = typeScale[role];
  if (refresh && role === 'bigNumber') return fontFamilyFor('sans', 800);
  return fontFamilyFor(t.family, t.weight);
}

/**
 * React Native text style for a type role. Pure: same input, same output.
 * Weight is carried by the font family (one file per weight), so `fontWeight` is not set.
 * `refresh`: the light-theme refresh is on (useTheme().refresh), which changes bigNumber's family only.
 */
export function textStyle(role: TypeRole, device: Device, refresh = false): TextStyle {
  const t = typeScale[role];
  const fontSize = t.size[device];
  const color = role === 'hand' ? palette.magentaDeep : t.muted ? palette.text2 : palette.ink;
  return {
    fontFamily: familyFor(role, refresh),
    fontSize,
    ...(t.trackingEm !== undefined && { letterSpacing: round2(t.trackingEm * fontSize) }),
    color,
    ...(t.rotateDeg !== undefined && { transform: [{ rotate: `${t.rotateDeg}deg` }] }),
    ...(t.tabular && { fontVariant: ['tabular-nums'] }),
  };
}

/**
 * The workout logging pages read their text this much bigger than the rest of the app, so it is easy to read at
 * arm's length in the gym. App-wide sizes stay as they are.
 */
export const LOG_TEXT_SCALE = 1.1;

/**
 * On an iPad the logging pages read bigger again (iPad logger layout): the wider column and taller boxes would make the
 * phone's sizes look small, and the iPad often sits further away, on a bench or a stand.
 */
export const LOG_TEXT_SCALE_TABLET = 1.2;

/** A type role on the logging pages: the app's size times LOG_TEXT_SCALE (iPad: _TABLET), rounded to whole points. */
export function logTextStyle(role: TypeRole, device: Device, refresh = false): TextStyle {
  const t = typeScale[role];
  const fontSize = Math.round(t.size[device] * (device === 'tablet' ? LOG_TEXT_SCALE_TABLET : LOG_TEXT_SCALE));
  const base = textStyle(role, device, refresh);
  return {
    ...base,
    // The logger stays in Bricolage (PO, 2026-11-23): the serif is for screen titles and big display numbers only.
    ...(t.family === 'serif' && { fontFamily: fontFamilyFor('sans', 800) }),
    fontSize,
    ...(t.trackingEm !== undefined && { letterSpacing: round2(t.trackingEm * fontSize) }),
  };
}

/**
 * The most a logging text may grow with the phone's text size (Dynamic Type), as a multiplier on its logging size.
 * `appCap` is the cap at the app's size; dividing by the logging scale keeps the largest size in points where it was,
 * so numbers that fit their box before still fit.
 */
export const logMaxFontScale = (appCap: number) => round2(appCap / LOG_TEXT_SCALE);
