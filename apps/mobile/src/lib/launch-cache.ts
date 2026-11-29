// What the app saves on the phone so a launch can draw the signed-in app straight away (build 18 launch speed):
// the stored session's user (read without waiting for a token refresh) and the coach link (claim) as last checked.
// Both are only a head start: the real session (supabase-js, refreshed when needed) and the real coach link
// (currentWorkspace, read on every launch and return to the app) replace them moments later, and the database
// enforces access either way. A removed client is still moved out by that check. Parsing is tolerant: anything
// unreadable or of another shape counts as "nothing saved" (older or newer builds may have written it).
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import type { ClaimedWorkspace } from './claim';
import { todayCacheKey } from './device-cache-keys';
import { isSignedInAs } from './me';

/** The session supabase-js saved, if it is readable and has a user. Null otherwise (never throws). */
export function parseStoredSession(raw: string | null): Session | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Session> | null;
    if (typeof v !== 'object' || v === null) return null;
    if (typeof v.access_token !== 'string' || typeof v.refresh_token !== 'string') return null;
    if (typeof v.user !== 'object' || v.user === null || typeof v.user.id !== 'string' || v.user.id === '') return null;
    return v as Session;
  } catch {
    return null;
  }
}

/** This user's last checked coach link: `caltracker.today.claim.<userId>` (forgotten on Sign out). */
export const claimCacheKey = (userId: string) => todayCacheKey('claim', userId);

/** The saved coach link, or null when none is saved or it is unreadable. */
export function parseCachedClaim(raw: string | null): ClaimedWorkspace | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { workspaceId?: unknown; workspaceName?: unknown } | null;
    if (typeof v !== 'object' || v === null) return null;
    if (typeof v.workspaceId !== 'string' || v.workspaceId === '') return null;
    return { workspaceId: v.workspaceId, workspaceName: typeof v.workspaceName === 'string' ? v.workspaceName : '' };
  } catch {
    return null;
  }
}

export async function readCachedClaim(userId: string): Promise<ClaimedWorkspace | null> {
  try {
    return parseCachedClaim(await AsyncStorage.getItem(claimCacheKey(userId)));
  } catch {
    return null;
  }
}

/**
 * Saves the coach link a check just read, or forgets it when there is none (removed, coach's own account, not joined
 * yet), so the next launch never shows the app to a client without a coach. Best effort.
 */
export async function cacheClaim(userId: string, workspace: ClaimedWorkspace | null): Promise<void> {
  try {
    if (workspace) {
      // Never after Sign out or an account switch (the check may answer late).
      if (isSignedInAs(userId)) await AsyncStorage.setItem(claimCacheKey(userId), JSON.stringify(workspace));
    }
    else await AsyncStorage.removeItem(claimCacheKey(userId));
  } catch {
    // the saved copy is only a head start
  }
}
