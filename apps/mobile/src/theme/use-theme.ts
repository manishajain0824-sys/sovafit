import { colors, type ColorToken, type ThemeName, type TypeRole } from '@caltracker/design-tokens';
import { useMemo } from 'react';
import { useColorScheme, useWindowDimensions, type TextStyle } from 'react-native';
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
};

/** The current theme (Appearance setting or the phone's). `device` is 'tablet' at 600 pt wide and up. */
export function useTheme(): Theme {
  const { width } = useWindowDimensions();
  const device = deviceFor(width);
  const scheme: ThemeName = useColorScheme() === 'dark' ? 'dark' : 'light';
  return useMemo(
    () => ({
      colors: colors[scheme],
      scheme,
      text: (role: TypeRole) => textStyle(role, device),
      logText: (role: TypeRole) => logTextStyle(role, device),
      space,
      radius,
      device,
    }),
    [device, scheme],
  );
}
