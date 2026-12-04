// The switch for the client app's dark-theme refresh (approved mockup, head coach, 3 Dec 2026:
// sovafit-ops/mockups/coach-dark-theme, client-app section; theme/dark-refresh.ts holds the values). The sister of
// light-theme-flag.ts, and the same rules.
//
// Who sees it: ONLY internal accounts (the owner, the head coach and the team): the same check, list and phone cache
// as logger v2 (useInternalAccount in logger-v2-flag.ts: public.analytics_internal(), which compares SHA-256 hashes of
// the signed-in email; no address is ever in the app). Every other client keeps today's dark theme. Light mode is not
// touched (its refresh has its own switch). iOS only (iPhone and iPad): Android draws the light theme only.
// - DARK_THEME_EVERYONE = true gives it to every iOS client: it is then applied when this module loads (the root
//   layout imports it), before the first frame: no internal-account check, no redraw, no remount. One OTA.
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { setDarkRefresh } from '../theme/dark-refresh';
import { redrawScreens } from '../theme/use-appearance';
import { useInternalAccount } from './logger-v2-flag';
import { useActiveLog } from './use-active-log';

/** Every client gets the refreshed dark theme (not only internal accounts). False = internal accounts only. */
export const DARK_THEME_EVERYONE = false;

/** Whether the refreshed dark theme is on (Dark only; useTheme() checks the scheme). */
export function darkThemeOn({ everyone, internal, ios }: { everyone: boolean; internal: boolean; ios: boolean }): boolean {
  return ios && (everyone || internal);
}

/** Whether the refresh is on before anyone signs in (the whole rollout; internal accounts are only known later). */
export function darkThemeAtLoad({ everyone, ios }: { everyone: boolean; ios: boolean }): boolean {
  return darkThemeOn({ everyone, internal: false, ios });
}

// Rolled out to everyone: switch the colours on now, while the app's modules load, so the first frame (sign-in included)
// already has the new look and DarkThemeSync never finds anything to change (no redraw, no remount, for anyone).
if (darkThemeAtLoad({ everyone: DARK_THEME_EVERYONE, ios: Platform.OS === 'ios' })) setDarkRefresh(true);

/** Rolled out to everyone, nobody needs the internal-account answer (no stored read, no server check). */
const useInternalForTheme: () => boolean = DARK_THEME_EVERYONE ? () => false : useInternalAccount;

/** Whether the refreshed dark theme is on for the signed-in user now (false while their internal answer is unknown). */
export function useDarkThemeRefresh(): boolean {
  return darkThemeOn({ everyone: DARK_THEME_EVERYONE, internal: useInternalForTheme(), ios: Platform.OS === 'ios' });
}

/**
 * Whether a change of the switch may be applied now. Applying redraws every signed-in screen (the navigator's key moves
 * on), which would drop what is being typed in the workout logger, so a change waits while a workout is stored on the
 * phone (in progress, or finished and still uploading) and applies once it is gone.
 */
export function canApplyDarkTheme({ workoutStored }: { workoutStored: boolean }): boolean {
  return !workoutStored;
}

/**
 * Keeps the theme in step with the switch (signed-in layout). When it changes, every colour's dark half is rewritten in
 * place and the screens already drawn are drawn again (same as an Appearance change; navigation state is kept). Never
 * during a workout (canApplyDarkTheme). The phone's saved internal answer arrives at once on launch, so an internal
 * account sees the new look from its first signed-in screen in practice. Signing out leaves the last answer in force
 * until the app restarts.
 */
export function DarkThemeSync(): null {
  const on = useDarkThemeRefresh();
  const workoutStored = useActiveLog().log !== null;
  useEffect(() => {
    if (!canApplyDarkTheme({ workoutStored })) return;
    if (setDarkRefresh(on)) redrawScreens();
  }, [on, workoutStored]);
  return null;
}
