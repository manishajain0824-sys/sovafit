// The switch for the client app's light-theme refresh (approved mockup, head coach, 3 Dec 2026:
// sovafit-ops/mockups/light-theme-refresh; theme/light-refresh.ts holds the values).
//
// Who sees it: ONLY internal accounts (the owner, the head coach and the team): the same check, list and phone cache
// as logger v2 (useInternalAccount in logger-v2-flag.ts: public.analytics_internal(), which compares SHA-256 hashes of
// the signed-in email; no address is ever in the app). Every other client keeps the light theme as it was. Dark mode is
// the same for everyone. iOS only (iPhone and iPad): Android draws the light theme from plain strings that can't be
// swapped at run time (theme/dynamic-color.ts), so it keeps today's look.
// - LIGHT_THEME_EVERYONE = true gives it to every client: a one-line over-the-air update, no build, no migration.
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { setLightRefresh } from '../theme/light-refresh';
import { redrawScreens } from '../theme/use-appearance';
import { useInternalAccount } from './logger-v2-flag';
import { useActiveLog } from './use-active-log';

/** Every client gets the refreshed light theme (not only internal accounts). Flip to true to roll it out: one OTA. */
export const LIGHT_THEME_EVERYONE = false;

/** Whether the refreshed light theme is on (Light only; useTheme() checks the scheme). */
export function lightThemeOn({ everyone, internal, ios }: { everyone: boolean; internal: boolean; ios: boolean }): boolean {
  return ios && (everyone || internal);
}

/** Whether the refreshed light theme is on for the signed-in user now (false while their internal answer is unknown). */
export function useLightThemeRefresh(): boolean {
  return lightThemeOn({ everyone: LIGHT_THEME_EVERYONE, internal: useInternalAccount(), ios: Platform.OS === 'ios' });
}

/**
 * Whether a change of the switch may be applied now. Applying redraws every signed-in screen (the navigator's key moves
 * on), which would drop what is being typed in the workout logger, so a change waits while a workout is stored on the
 * phone (in progress, or finished and still uploading) and applies once it is gone.
 */
export function canApplyLightTheme({ workoutStored }: { workoutStored: boolean }): boolean {
  return !workoutStored;
}

/**
 * Keeps the theme in step with the switch (signed-in layout). When it changes, every colour's light half is rewritten in
 * place and the screens already drawn are drawn again (same as an Appearance change; navigation state is kept). Never
 * during a workout (canApplyLightTheme). Signing out leaves the last answer in force until the app restarts, so the
 * sign-in screen keeps the refreshed look after an internal account signs out.
 */
export function LightThemeSync(): null {
  const on = useLightThemeRefresh();
  const workoutStored = useActiveLog().log !== null;
  useEffect(() => {
    if (!canApplyLightTheme({ workoutStored })) return;
    if (setLightRefresh(on)) redrawScreens();
  }, [on, workoutStored]);
  return null;
}
