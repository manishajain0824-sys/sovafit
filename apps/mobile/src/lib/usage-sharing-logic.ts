// "Share anonymous usage statistics" on Profile (privacy policy: consent can be withdrawn at any time). The choice
// lives in the account (public.privacy_prefs, no row = on), so it follows the person to the coach website and other
// phones; this phone keeps a copy so the switch applies at once on the next launch, before the network answers.
// Pure, so it is unit tested; usage-sharing.ts wires it to Supabase, AsyncStorage and the analytics client.

/** This user's copy of the switch (removed on Sign out with every other account key). */
export const shareUsageKey = (userId: string) => `caltracker.shareUsage.${userId}`;

export function parseShareUsage(raw: string | null | undefined): boolean | null {
  return raw === 'on' ? true : raw === 'off' ? false : null;
}

export const formatShareUsage = (on: boolean) => (on ? 'on' : 'off');

export type UsageSharingDeps = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  /** The account's switch (true when there is no row yet). Throws when it cannot be read. */
  fetchRemote: (userId: string) => Promise<boolean>;
  /** Starts or stops analytics on this phone. */
  apply: (on: boolean) => void;
};

export type SignInWatchDeps = {
  /** Nothing leaves the phone until the answer is applied. */
  hold: () => void;
  /** Signed out: there is no account to ask, so anonymous use is counted as before. */
  signedOut: () => void;
  /** Reads and applies this person's answer (syncUsageSharing). */
  sync: (userId: string) => void;
};

/**
 * Fed with the signed-in user id on every auth event (launch, sign-in, token refresh, sign-out). Holds analytics the
 * moment a different person appears, before any screen can raise an event, then reads their answer. Repeats for the
 * same person (token refreshes) do nothing.
 */
export function createSignInWatcher(deps: SignInWatchDeps): (userId: string | null) => void {
  let current: string | null | undefined;
  return (userId) => {
    if (userId === current) return;
    current = userId;
    if (userId === null) {
      deps.signedOut();
      return;
    }
    deps.hold();
    deps.sync(userId);
  };
}

/**
 * Sign-in / launch: the phone's copy first (instant), then the account's answer, which wins and is saved. Offline with
 * no copy: nothing changes (PostHog keeps its own opt-out from an earlier switch-off on this phone). Never throws.
 * Returns the switch as now applied, or null when it is still unknown.
 */
export async function syncUsageSharing(userId: string, deps: UsageSharingDeps): Promise<boolean | null> {
  const cached = await deps.getItem(shareUsageKey(userId)).then(parseShareUsage, () => null);
  if (cached !== null) deps.apply(cached);
  try {
    const remote = await deps.fetchRemote(userId);
    if (remote !== cached) deps.apply(remote);
    await deps.setItem(shareUsageKey(userId), formatShareUsage(remote)).catch(() => undefined);
    return remote;
  } catch {
    return cached;
  }
}
