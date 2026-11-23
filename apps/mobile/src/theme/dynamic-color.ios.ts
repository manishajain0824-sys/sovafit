import { DynamicColorIOS, type ColorValue } from 'react-native';

/**
 * One colour for both themes: iOS picks the light or dark value from the screen's current appearance, so the whole
 * app switches at once when the phone (or the Appearance setting) changes, StyleSheets included.
 */
export function dynamicColor(light: string, dark: string): ColorValue {
  return DynamicColorIOS({ light, dark });
}
