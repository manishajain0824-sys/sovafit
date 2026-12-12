// The switch for the client app's light-theme refresh (approved mockup, head coach, 3 Dec 2026:
// sovafit-ops/mockups/light-theme-refresh; theme/light-refresh.ts holds the values).
//
// Who sees it: ONLY internal accounts (the owner, the head coach and the team): the same check, list and phone cache
// as logger v2 (useInternalAccount in logger-v2-flag.ts: public.analytics_internal(), which compares SHA-256 hashes of
// the signed-in email; no address is ever in the app). Every other client keeps the light theme as it was. Dark mode is
// the same for everyone. Android draws the light theme from plain strings that can't be swapped at run time
// (theme/dynamic-color.android.ts), so it gets the refresh only while it is rolled out to everyone (then its colours are
// made with the refreshed values from the start); the internal-accounts-only rollout stays iOS only.
// - LIGHT_THEME_EVERYONE = true (head coach, 3 Dec 2026): every iOS client gets it. It is then applied when this module
//   loads (the root layout imports it), before the first frame: no internal-account check, no redraw, no remount.
//   Setting it back to false returns to the internal-accounts-only rollout above (one OTA).
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { setLightRefresh } from '../theme/light-refresh';
import { redrawScreens } from '../theme/use-appearance';
import { useInternalAccount } from './logger-v2-flag';
import { LIGHT_THEME_EVERYONE } from '../theme/light-theme-everyone';
import { useActiveLog } from './use-active-log';

export { LIGHT_THEME_EVERYONE };

/**
 * Whether the refreshed light theme is on (Light only; useTheme() checks the scheme). Rolled out to everyone, every
 * phone gets it (Android too); internal accounts only, only iOS (Android's colours can't change after load).
 */
export function lightThemeOn({ everyone, internal, ios }: { everyone: boolean; internal: boolean; ios: boolean }): boolean {
  return everyone || (ios && internal);
}

/** Whether the refresh is on before anyone signs in (the whole rollout; internal accounts are only known later). */
export function lightThemeAtLoad({ everyone, ios }: { everyone: boolean; ios: boolean }): boolean {
  return lightThemeOn({ everyone, internal: false, ios });
}

// Rolled out to everyone: switch the colours on now, while the app's modules load, so the first frame (sign-in included)
// already has the new look and LightThemeSync never finds anything to change (no redraw, no remount, for anyone).
if (lightThemeAtLoad({ everyone: LIGHT_THEME_EVERYONE, ios: Platform.OS === 'ios' })) setLightRefresh(true);

/** Rolled out to everyone, nobody needs the internal-account answer (no stored read, no server check). */
const useInternalForTheme: () => boolean = LIGHT_THEME_EVERYONE ? () => false : useInternalAccount;

/** Whether the refreshed light theme is on for the signed-in user now (false while their internal answer is unknown). */
export function useLightThemeRefresh(): boolean {
  return lightThemeOn({ everyone: LIGHT_THEME_EVERYONE, internal: useInternalForTheme(), ios: Platform.OS === 'ios' });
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
 * during a workout (canApplyLightTheme). Rolled out to everyone, the answer is already in force from load, so this never
 * changes anything. Signing out leaves the last answer in force until the app restarts, so the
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
