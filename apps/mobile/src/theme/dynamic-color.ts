import type { ColorValue } from 'react-native';
import type { Pin } from './pin-colors';

/**
 * One colour for both themes. This default (unit tests) gives the light value; iOS uses dynamic-color.ios.ts,
 * where the system resolves the right one as the theme changes, even inside StyleSheets made at load time, and
 * Android uses dynamic-color.android.ts (the refreshed light value while the refresh is rolled out to everyone).
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same signature as the iOS file; only light is used here
export function dynamicColor(light: string, _dark: string, _refreshLight?: string, _refreshDark?: string): ColorValue {
  return light;
}

/** iOS only (see dynamic-color.ios.ts); nothing to pin elsewhere. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same signature as the iOS file
export function pinDynamicColors(_pin: Pin): void {}

/** iOS only (see dynamic-color.ios.ts): the refresh is never on elsewhere. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same signature as the iOS file
export function setRefreshColors(_on: boolean): void {}

/** iOS only (see dynamic-color.ios.ts): the dark refresh is never on elsewhere. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same signature as the iOS file
export function setDarkRefreshColors(_on: boolean): void {}
