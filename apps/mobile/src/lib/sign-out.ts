// The one explicit sign-out, also used after Delete account. Before ending the session it forgets everything this
// phone saved for any account (device-cache-keys.ts keysToForget: every `caltracker.` key except the phone-wide
// settings), including the send queues, form answers and workouts, and the photo files queued for sending. A shared
// or handed-on phone must not keep the last person's health data. Settings warns first when something is unsent.
// Only this explicit action does that: a failed offline token refresh must keep the saved data usable.
// First of all it removes this iPhone from the account's push devices (while the session can still do that), so the
// old account's notifications never reach the phone; with no signal it gives up after 3 s and signs out anyway
// (signing in as someone else moves the token to them too).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { keysToForget, unsentCount } from './device-cache-keys';
import { deleteAllLocalPhotos } from './outbox-files';
import { resetAnalytics } from './analytics/client';
import { setBadge, unregisterDevice } from './push';
import { supabase } from './supabase';

const UNREGISTER_TIMEOUT_MS = 3000;
/** A screen still closing may save its queue once more after sign-out: sweep again after this. */
const LATE_SWEEP_MS = 1500;
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Removes every saved key of the app (but the phone settings) and the queued photo files. Never throws. */
export async function forgetThisPhone(): Promise<void> {
  try {
    const keys = keysToForget(await AsyncStorage.getAllKeys());
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch {
    // best effort; never block signing out on it
  }
  try {
    deleteAllLocalPhotos();
  } catch {
    // already gone
  }
}

export async function signOutAndForget(): Promise<void> {
  await Promise.race([unregisterDevice(UNREGISTER_TIMEOUT_MS), delay(UNREGISTER_TIMEOUT_MS)]);
  setBadge(0);
  await forgetThisPhone();
  resetAnalytics();
  await supabase.auth.signOut();
  await forgetThisPhone();
  setTimeout(() => {
    void (async () => {
      // Only while still signed out: never touch the next account's fresh copies.
      const { data } = await supabase.auth.getSession();
      if (!data.session) await forgetThisPhone();
    })().catch(() => undefined);
  }, LATE_SWEEP_MS);
}

/** How many messages, meals, form answers and finished workouts are still waiting to be sent on this phone. */
export async function unsentOnThisPhone(): Promise<number> {
  try {
    const keys = keysToForget(await AsyncStorage.getAllKeys());
    return unsentCount(await AsyncStorage.multiGet(keys));
  } catch {
    return 0;
  }
}
