import { useEffect } from 'react';
import { Appearance as NativeAppearance, AppState, Platform } from 'react-native';
import { reloadApp } from '../lib/reload-app';
import { useActiveLog } from '../lib/use-active-log';
import { START } from './android-start';
import { followPhoneNow } from './android-theme';
import { useAppearance } from './use-appearance';

// Android, Match my phone: the phone switching Light/Dark (by hand or at sunset) restarts the app's code into the new
// theme (android-theme.ts says why it can't switch in place), at the next time the app comes to the front, never while
// a workout is stored on the phone. A switch while the app is on screen (quick settings) waits for that too, so nothing
// being typed is lost. iOS switches in place and never uses this.

/** A workout is stored on the phone (signed-in area): no restart until it is gone. */
let blocked = false;

/** How soon after coming to the front the phone's change may still arrive (Android sends it once the app is shown). */
const FRONT_GRACE_MS = 2000;

function check(choice: Parameters<typeof followPhoneNow>[0]['choice']): void {
  if (!followPhoneNow({ choice, phone: NativeAppearance.getColorScheme(), start: START, blocked })) return;
  void reloadApp();
}

/** Root layout: follows the phone's theme on Android (does nothing on iOS). */
export function useFollowPhoneTheme(): void {
  const [choice] = useAppearance();
  useEffect(() => {
    if (Platform.OS !== 'android' || choice !== 'system') return;
    let frontAt = 0;
    const app = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      frontAt = Date.now();
      check(choice);
    });
    const phone = NativeAppearance.addChangeListener(() => {
      if (AppState.currentState !== 'active' || Date.now() - frontAt < FRONT_GRACE_MS) check(choice);
    });
    return () => {
      app.remove();
      phone.remove();
    };
  }, [choice]);
}

/** Signed-in layout: holds the phone-theme restart while a workout is stored (it then waits for the next return). */
export function ThemeRestartGuard(): null {
  const workoutStored = useActiveLog().log !== null;
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    blocked = workoutStored;
    return () => {
      blocked = false;
    };
  }, [workoutStored]);
  return null;
}
