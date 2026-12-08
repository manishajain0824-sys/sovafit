import type { ColorValue } from 'react-native';
import { LIGHT_THEME_EVERYONE } from './light-theme-everyone';
import type { Pin } from './pin-colors';

/**
 * One colour for both themes, Android. Android has no DynamicColorIOS, so a colour is a plain string fixed when it is
 * made, and the app is always Light on Android (useTheme, use-appearance) until a real Android dark mode ships. While
 * the light-theme refresh is rolled out to everyone (LIGHT_THEME_EVERYONE), every colour is made with its refreshed
 * light value from the start, matching iOS; otherwise today's light value. The dark values are never used here.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same signature as the iOS file; dark halves unused on Android
export function dynamicColor(light: string, _dark: string, refreshLight?: string, _refreshDark?: string): ColorValue {
  return LIGHT_THEME_EVERYONE && refreshLight !== undefined ? refreshLight : light;
}

/** iOS only (see dynamic-color.ios.ts): Android is always Light, nothing to pin. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same signature as the iOS file
export function pinDynamicColors(_pin: Pin): void {}

/** The refresh is decided when the colours are made (LIGHT_THEME_EVERYONE); nothing changes in place on Android. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same signature as the iOS file
export function setRefreshColors(_on: boolean): void {}

/** iOS only (see dynamic-color.ios.ts): Android has no dark theme yet. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same signature as the iOS file
export function setDarkRefreshColors(_on: boolean): void {}
