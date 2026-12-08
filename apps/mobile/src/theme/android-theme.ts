import { parseAppearance, type Appearance, type ThemeName } from '@caltracker/design-tokens';

// Android dark mode (plan task A2, option 2). Android has no DynamicColorIOS: a colour in a StyleSheet is a plain string
// fixed when the module loads. So the theme is chosen ONCE, when the app's code starts (the saved Appearance choice and
// the phone's setting), every colour is made for it, and a change of theme restarts the app's code (a quick reload, the
// same as an update) instead of switching in place. Pure rules here; android-start.ts reads the phone, use-appearance.ts
// and android-follow-phone.ts restart. iOS never uses this file.

/** The theme the app's code started in on Android: every StyleSheet colour and useTheme() agree on it until a restart. */
export type StartTheme = {
  /** The Appearance choice saved on this phone (Match my phone by default). */
  choice: Appearance;
  /** The theme drawn: the choice, or the phone's setting with Match my phone. */
  scheme: ThemeName;
  /** The dark-theme refresh (#182) is on: rolled out to everyone, or this phone's saved internal-account answer. */
  darkRefresh: boolean;
};

/** The theme for a choice: Light or Dark as chosen; Match my phone follows the phone (Light when it doesn't say). */
export function schemeOf(choice: Appearance, phone: string | null | undefined): ThemeName {
  if (choice !== 'system') return choice;
  return phone === 'dark' ? 'dark' : 'light';
}

/** The start-up theme from what this phone saved (junk or nothing: Match my phone, no dark refresh) and the phone. */
export function startThemeFor({
  storedChoice,
  phone,
  storedDarkRefresh,
  darkEveryone,
}: {
  storedChoice: string | null;
  phone: string | null | undefined;
  storedDarkRefresh: string | null;
  darkEveryone: boolean;
}): StartTheme {
  const choice = parseAppearance(storedChoice, 'system');
  return { choice, scheme: schemeOf(choice, phone), darkRefresh: darkEveryone || storedDarkRefresh === '1' };
}

/**
 * One colour on Android: the start-up theme's value. Light: the light-theme refresh's value while it is rolled out to
 * everyone (as on iOS), else today's. Dark: the dark-theme refresh's value while that is on (its gate, as on iOS), else
 * today's.
 */
export function colorFor(
  start: Pick<StartTheme, 'scheme' | 'darkRefresh'>,
  lightEveryone: boolean,
  light: string,
  dark: string,
  refreshLight?: string,
  refreshDark?: string,
): string {
  if (start.scheme === 'dark') return start.darkRefresh && refreshDark !== undefined ? refreshDark : dark;
  return lightEveryone && refreshLight !== undefined ? refreshLight : light;
}

/**
 * Whether a new Appearance choice needs the app restarted: the theme it draws differs from the one the code started in.
 * (On Android the choice's pin changes nothing by itself: colours are made for one theme only.)
 */
export function choiceNeedsRestart(start: Pick<StartTheme, 'scheme'>, next: Appearance, phone: string | null | undefined): boolean {
  return schemeOf(next, phone) !== start.scheme;
}

/**
 * With Match my phone, whether the phone's change of Light/Dark should restart the app now: only when the phone now
 * differs from the theme drawn, and never while a workout is stored on the phone (a restart would drop what is being
 * typed in the logger; it applies once the workout is gone, or at the next start).
 */
export function followPhoneNow({
  choice,
  phone,
  start,
  blocked,
}: {
  choice: Appearance;
  phone: string | null | undefined;
  start: Pick<StartTheme, 'scheme'>;
  blocked: boolean;
}): boolean {
  return choice === 'system' && !blocked && schemeOf('system', phone) !== start.scheme;
}

/**
 * What to do when the dark refresh's gate answers on Android (signed in). `save`: remember the answer on this phone,
 * so the next start makes its colours with it. `restart`: only to turn it ON, only while Dark is on screen, and never
 * during a workout. Turning it off waits for the next start: the internal-account answer is briefly "no" while it is
 * read at launch, and restarting on that would flicker.
 */
export function darkRefreshStep({
  on,
  saved,
  start,
  workoutStored,
}: {
  on: boolean;
  saved: boolean;
  start: Pick<StartTheme, 'scheme' | 'darkRefresh'>;
  workoutStored: boolean;
}): { save: boolean; restart: boolean } {
  return { save: on !== saved, restart: on && !start.darkRefresh && start.scheme === 'dark' && !workoutStored };
}
