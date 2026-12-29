// The one explicit sign-out, also used after Delete account. First it removes this iPhone from the account's push
// devices (while the session can still do that; with no signal it gives up after 3 s). Then it signs out, and only
// once the phone really has no session any more does it forget everything this phone saved for any account
// (device-cache-keys.ts keysToForget: every `caltracker.` key except the phone-wide settings, including the send
// queues, form answers and workouts), the queued photo files and the scheduled local notifications. A sign-out that
// didn't take wipes nothing and returns false, so the screen can say "Couldn't sign out. Try again."
// Only this explicit action wipes: a failed offline token refresh must keep the saved data usable.
import { clearPhotoCaches } from './clear-photo-cache';
import { clearRecipeMediaCache } from './recipe-media-cache';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { agreementQueue } from './join-consent-api';
import { keysToForget, unsentCount } from './device-cache-keys';
import { forgetFoodLines } from './food-added-line';
import { clearAllLocalNotifications } from './log-notifications';
import { deleteAllLocalPhotos } from './outbox-files';
import { resetAnalytics } from './analytics/client';
import { setBadge, unregisterDevice } from './push';
import { largeSecureStore } from './secure-storage';
import { supabase } from './supabase';

const UNREGISTER_TIMEOUT_MS = 3000;
const CLEAR_CACHES_TIMEOUT_MS = 3000;
/** A screen still closing may save its queue once more after sign-out: sweep again after this. */
const LATE_SWEEP_MS = 1500;
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const SIGN_OUT_FAILED = 'Couldn’t sign out. Try again.';

/** Removes every saved key of the app (but the phone settings) and the queued photo files. Never throws. */
export async function forgetThisPhone(): Promise<void> {
  try {
    const keys = keysToForget(await AsyncStorage.getAllKeys());
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch {
    // best effort
  }
  try {
    deleteAllLocalPhotos();
  } catch {
    // already gone
  }
  // The image cache keeps pictures on disk (coach exercise pictures among them). Last and with a limit: it never throws,
  // and a phone that is slow to empty it still finishes signing out.
  await Promise.race([clearPhotoCaches().catch(() => undefined), delay(CLEAR_CACHES_TIMEOUT_MS)]);
}

async function signedOut(): Promise<boolean> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session === null;
  } catch {
    return false;
  }
}

/** Signs out, then wipes the phone. False when the session is still there (nothing was wiped). */
export async function signOutAndForget(): Promise<boolean> {
  await Promise.race([unregisterDevice(UNREGISTER_TIMEOUT_MS), delay(UNREGISTER_TIMEOUT_MS)]);
  try {
    await supabase.auth.signOut();
  } catch {
    // checked below
  }
  if (!(await signedOut())) return false;
  // supabase signOut already removed the session (and its memory copy); drop any other remembered value too.
  largeSecureStore.forgetMemory();
  clearRecipeMediaCache();
  agreementQueue.forget();
  forgetFoodLines(); // Food's "Added …" or "Couldn't add …" line, also from an add still on its way
  setBadge(0);
  resetAnalytics();
  await clearAllLocalNotifications();
  await forgetThisPhone();
  setTimeout(() => {
    void (async () => {
      // Only while still signed out: never touch the next account's fresh copies.
      if (await signedOut()) await forgetThisPhone();
    })().catch(() => undefined);
  }, LATE_SWEEP_MS);
  return true;
}

/** How many messages, meals, form answers and workouts are still waiting to be sent (or in progress) on this phone. */
export async function unsentOnThisPhone(): Promise<number> {
  try {
    const keys = keysToForget(await AsyncStorage.getAllKeys());
    return unsentCount(await AsyncStorage.multiGet(keys));
  } catch {
    return 0;
  }
}
