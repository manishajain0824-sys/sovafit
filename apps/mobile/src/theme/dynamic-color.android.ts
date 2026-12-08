import type { ColorValue } from 'react-native';
import { START } from './android-start';
import { colorFor } from './android-theme';
import { LIGHT_THEME_EVERYONE } from './light-theme-everyone';
import type { Pin } from './pin-colors';

/**
 * One colour for both themes, Android. Android has no DynamicColorIOS, so a colour is a plain string fixed when it is
 * made: the value for the theme the app's code started in (START, android-start.ts). A change of theme restarts the
 * code (use-appearance.ts, android-follow-phone.ts), so StyleSheets and useTheme() always agree.
 */
export function dynamicColor(light: string, dark: string, refreshLight?: string, refreshDark?: string): ColorValue {
  return colorFor(START, LIGHT_THEME_EVERYONE, light, dark, refreshLight, refreshDark);
}

/** iOS only (see dynamic-color.ios.ts): Android's colours are made for one theme, nothing to pin. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same signature as the iOS file
export function pinDynamicColors(_pin: Pin): void {}

/** The light refresh is decided when the colours are made (LIGHT_THEME_EVERYONE); nothing changes in place on Android. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same signature as the iOS file
export function setRefreshColors(_on: boolean): void {}

/** The dark refresh is decided when the colours are made (START.darkRefresh); a change applies at the next start. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- same signature as the iOS file
export function setDarkRefreshColors(_on: boolean): void {}
