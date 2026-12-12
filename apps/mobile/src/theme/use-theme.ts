import { colors, type ColorToken, type ThemeName, type TypeRole } from '@caltracker/design-tokens';
import { useMemo } from 'react';
import { Platform, useColorScheme, useWindowDimensions, type TextStyle, type ViewStyle } from 'react-native';
import { START } from './android-start';
import { DARK_CARET, darkLiftStyle, REFRESH_DARK, useDarkRefreshOn } from './dark-refresh';
import { BIG_LABEL_SIZE, liftStyle, REFRESH_LIGHT, useLightRefreshOn, type LiftKind } from './light-refresh';
import { deviceFor, radius, space, type Device } from './theme';
import { logTextStyle, textStyle } from './typography';

export type Theme = {
  /** Plain colour strings for the theme on screen now (the component re-renders when it changes). */
  colors: Record<ColorToken, string>;
  scheme: ThemeName;
  text: (role: TypeRole) => TextStyle;
  /** The same roles, sized for the workout logging pages (a little bigger). */
  logText: (role: TypeRole) => TextStyle;
  space: typeof space;
  radius: typeof radius;
  device: Device;
  /** The light-theme refresh is on: its gate (lib/light-theme-flag.ts) AND Light. Dark and gate-off are unchanged. */
  refresh: boolean;
  /** The dark-theme refresh is on: its gate (lib/dark-theme-flag.ts) AND Dark. Light and gate-off are unchanged. */
  darkRefresh: boolean;
  /**
   * Either refresh is on for the theme on screen (`refresh || darkRefresh`): the structure both share (moderate titles,
   * numbers in the bold sans, lifted cards, secondary pills). Light-only details (white pills' fill colours aside, the
   * You tiles split, 19 pt labels) stay on `refresh`.
   */
  restyled: boolean;
  /** A card's 1 px border and soft shadow while a refresh is on; null otherwise (the view stays exactly as it was). */
  lift: (kind?: LiftKind) => ViewStyle | null;
  /** White on bright orange needs large text: the 19 pt label for big primary buttons while `refresh`; null otherwise. */
  bigLabel: () => TextStyle | null;
  /** Sheet titles: a moderate 24 pt serif with room before the × while `refresh`; null otherwise. */
  sheetTitle: () => TextStyle | null;
  /** A 1 px edge (chips, the current set, the Swap pill) while the dark refresh is on; null otherwise (today's width). */
  hairline: () => ViewStyle | null;
  /** The text caret and selection colour while the dark refresh is on (copper); undefined keeps the system's. */
  caret: string | undefined;
};

const BIG_LABEL: TextStyle = { fontSize: BIG_LABEL_SIZE };
const SHEET_TITLE: TextStyle = { fontSize: 24, marginRight: space[2] };
const HAIRLINE: ViewStyle = { borderWidth: 1 };

/**
 * The theme on screen for a phone scheme. iOS follows the phone (the Appearance override included). Android draws the
 * theme its code started in (`start`, android-start.ts): its StyleSheet colours are plain strings made for that theme,
 * so following the phone here before the restart would mix dark inline colours with light StyleSheets.
 */
export function schemeFor(phone: string | null | undefined, os: string, start: ThemeName = START.scheme): ThemeName {
  if (os === 'android') return start;
  return phone === 'dark' ? 'dark' : 'light';
}

/** The current theme (Appearance setting or the phone's). `device` is 'tablet' at 600 pt wide and up. */
export function useTheme(): Theme {
  const { width } = useWindowDimensions();
  const device = deviceFor(width);
  const scheme = schemeFor(useColorScheme(), Platform.OS);
  const refresh = useLightRefreshOn() && scheme === 'light';
  const darkRefresh = useDarkRefreshOn() && scheme === 'dark';
  const restyled = refresh || darkRefresh;
  return useMemo(
    () => ({
      colors: refresh ? REFRESH_LIGHT : darkRefresh ? REFRESH_DARK : colors[scheme],
      scheme,
      text: (role: TypeRole) => textStyle(role, device, restyled),
      logText: (role: TypeRole) => logTextStyle(role, device, restyled),
      space,
      radius,
      device,
      refresh,
      darkRefresh,
      restyled,
      lift: (kind: LiftKind = 'card') => liftStyle(kind, refresh) ?? darkLiftStyle(kind, darkRefresh),
      // Light label on button copper is 4.6 : 1 at any size, so the dark refresh keeps today's label size.
      bigLabel: () => (refresh ? BIG_LABEL : null),
      sheetTitle: () => (restyled ? SHEET_TITLE : null),
      hairline: () => (darkRefresh ? HAIRLINE : null),
      caret: darkRefresh ? DARK_CARET : undefined,
    }),
    [device, scheme, refresh, darkRefresh, restyled],
  );
}
