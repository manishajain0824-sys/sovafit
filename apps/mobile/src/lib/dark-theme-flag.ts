// The switch for the client app's dark-theme refresh (approved mockup, head coach, 3 Dec 2026:
// sovafit-ops/mockups/coach-dark-theme, client-app section; theme/dark-refresh.ts holds the values). The sister of
// light-theme-flag.ts, and the same rules.
//
// Who sees it: ONLY internal accounts (the owner, the head coach and the team): the same check, list and phone cache
// as logger v2 (useInternalAccount in logger-v2-flag.ts: public.analytics_internal(), which compares SHA-256 hashes of
// the signed-in email; no address is ever in the app). Every other client keeps today's dark theme. Light mode is not
// touched (its refresh has its own switch). iPhone, iPad and Android alike. Android's colours are made once, when the
// app's code starts (theme/android-theme.ts), so there the answer is saved on the phone and used from the next start;
// turning it on while Dark is on screen restarts the app's code once, at a safe moment (theme/restart-safety.ts).
// - DARK_THEME_EVERYONE = true gives it to every client: it is then applied when this module loads (the root
//   layout imports it), before the first frame: no internal-account check, no redraw, no remount. One OTA.
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { savedDarkRefreshAnswer, saveDarkRefreshAnswer, START } from '../theme/android-start';
import { darkRefreshStep } from '../theme/android-theme';
import { setDarkRefresh } from '../theme/dark-refresh';
import { DARK_THEME_EVERYONE } from '../theme/dark-theme-everyone';
import { redrawScreens } from '../theme/use-appearance';
import { useInternalAccount } from './logger-v2-flag';
import { requestAutoRestart } from '../theme/restart-safety';
import { useActiveLog } from './use-active-log';

export { DARK_THEME_EVERYONE };

/** Whether the refreshed dark theme is on (Dark only; useTheme() checks the scheme). */
export function darkThemeOn({ everyone, internal }: { everyone: boolean; internal: boolean }): boolean {
  return everyone || internal;
}

/**
 * Whether the refresh is on before anyone signs in: the whole rollout (internal accounts are only known later). On
 * Android also this phone's saved answer (`savedAndroid`), which its colours were made with (theme/android-start.ts).
 */
export function darkThemeAtLoad({ everyone, savedAndroid }: { everyone: boolean; savedAndroid: boolean }): boolean {
  return everyone || savedAndroid;
}

// Rolled out to everyone: switch the colours on now, while the app's modules load, so the first frame (sign-in included)
// already has the new look and DarkThemeSync never finds anything to change (no redraw, no remount, for anyone).
// Android: likewise when this phone's colours were made with it.
if (darkThemeAtLoad({ everyone: DARK_THEME_EVERYONE, savedAndroid: Platform.OS === 'android' && START.darkRefresh })) setDarkRefresh(true);

/** Rolled out to everyone, nobody needs the internal-account answer (no stored read, no server check). */
const useInternalForTheme: () => boolean = DARK_THEME_EVERYONE ? () => false : useInternalAccount;

/** Whether the refreshed dark theme is on for the signed-in user now (false while their internal answer is unknown). */
export function useDarkThemeRefresh(): boolean {
  return darkThemeOn({ everyone: DARK_THEME_EVERYONE, internal: useInternalForTheme() });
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
    if (Platform.OS === 'android') {
      // Android's colours stay as made until the next start: save the answer, restart only to turn it on in Dark, and
      // only at a safe moment (a tab's own screen, no sheet open, no workout stored; else at the next safe return).
      const step = darkRefreshStep({ on, saved: savedDarkRefreshAnswer(), start: START });
      if (step.save) saveDarkRefreshAnswer(on);
      // Restart only once the answer is saved: unsaved, the next start would make the same colours again (a loop).
      if (step.restart && savedDarkRefreshAnswer() === on) requestAutoRestart();
      return;
    }
    if (!canApplyDarkTheme({ workoutStored })) return;
    if (setDarkRefresh(on)) redrawScreens();
  }, [on, workoutStored]);
  return null;
}
