import type { ColorValue } from 'react-native';

/**
 * One colour for both themes. This default (Android, tests) gives the light value; iOS uses dynamic-color.ios.ts,
 * where the system resolves the right one as the theme changes, even inside StyleSheets made at load time.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same signature as the iOS file; only light is used here
export function dynamicColor(light: string, _dark: string): ColorValue {
  return light;
}
