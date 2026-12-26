// Wires photo-cache-owner.ts to the real phone: AsyncStorage, the one image-cache clearer and the auth events.
// A photo is cached on disk only after `photoCacheReady()` has resolved for the signed-in user.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearPhotoCachesChecked } from './clear-photo-cache';
import { myUserId } from './me';
import { createPhotoCacheOwner } from './photo-cache-owner';
import { supabase } from './supabase';

const owner = createPhotoCacheOwner({ storage: AsyncStorage, clear: clearPhotoCachesChecked });

// Eager: sign-in or switch clears right away. The event gives the user id itself (no supabase call inside the callback).
supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT' || !session) owner.signedOut();
  else void owner.settle(session.user.id);
});

/**
 * Resolves once the clear for the signed-in user has been tried (never rejects; instant once settled). After a failed or
 * timed-out clear the cache may still hold another account's files: they cannot be shown (a photo's path is only
 * requested by someone who may see it), and the clear is tried again at the next launch.
 */
export async function photoCacheReady(): Promise<void> {
  try {
    await owner.settle(await myUserId());
  } catch {
    // no session readable: no private photos to show
  }
}
