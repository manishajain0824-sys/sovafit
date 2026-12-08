import { usePathname } from 'expo-router';
import { useEffect } from 'react';
import { Appearance as NativeAppearance, AppState, Platform } from 'react-native';
import { useActiveLog } from '../lib/use-active-log';
import { START } from './android-start';
import { followPhoneNow } from './android-theme';
import { requestAutoRestart, retryPendingRestart, setRestartPathname, setRestartWorkoutStored } from './restart-safety';
import { useAppearance } from './use-appearance';

// Android, Match my phone: the phone switching Light/Dark (by hand or at sunset) restarts the app's code into the new
// theme (android-theme.ts says why it can't switch in place) when the app comes back to the front, and only at a safe
// moment (restart-safety.ts: a tab's own screen, no sheet open, no workout stored); otherwise it waits for the next
// return, or the next start. Also retries a held dark-refresh restart (dark-theme-flag.ts). iOS never uses this.

/** How soon after coming to the front the phone's change may still arrive (Android sends it once the app is shown). */
const FRONT_GRACE_MS = 2000;

/** Root layout: follows the phone's theme on Android and keeps the restart safety's route up to date (iOS: nothing). */
export function useFollowPhoneTheme(): void {
  const [choice] = useAppearance();
  const pathname = usePathname();
  useEffect(() => {
    if (Platform.OS === 'android') setRestartPathname(pathname);
  }, [pathname]);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const followPhone = () => {
      if (followPhoneNow({ choice, phone: NativeAppearance.getColorScheme(), start: START })) requestAutoRestart();
    };
    let frontAt = 0;
    const app = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      frontAt = Date.now();
      if (!retryPendingRestart()) followPhone();
    });
    const phone = NativeAppearance.addChangeListener(() => {
      if (AppState.currentState !== 'active' || Date.now() - frontAt < FRONT_GRACE_MS) followPhone();
    });
    return () => {
      app.remove();
      phone.remove();
    };
  }, [choice]);
}

/** Signed-in layout: tells the restart safety whether a workout is stored on the phone. */
export function ThemeRestartGuard(): null {
  const workoutStored = useActiveLog().log !== null;
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    setRestartWorkoutStored(workoutStored);
    return () => setRestartWorkoutStored(false);
  }, [workoutStored]);
  return null;
}
