// Community photos are cached on the phone under their storage path (not the signed link, which changes), so they
// stay on disk between launches. They are private, so they must be gone for the next account: Sign out already empties
// the image cache (clear-photo-cache.ts) and forgets every `caltracker.` key, this remembered id included. This file
// covers the other way in: a different user's session than the last one who used the cache (switch, or a session that
// expired without Sign out). Pure logic with injected storage and clearer, so it is unit tested.

/** The user who last used the image cache on this phone. Under `caltracker.` so Sign out forgets it with the rest. */
export const PHOTO_CACHE_USER_KEY = 'caltracker.photoCacheUser';

export type PhotoImageSource = { uri: string; cacheKey?: string; cachePolicy?: 'none' };

/**
 * The image source for a private photo: loaded from the signed link, filed in the cache under its storage path.
 * A key that is missing or looks like a link (has a scheme or a query) would put a token on disk: such a photo is not cached.
 */
export function photoImageSource(signedUrl: string, storagePath: string | undefined): PhotoImageSource {
  if (!storagePath || /:\/\/|[?#]/.test(storagePath)) return { uri: signedUrl, cachePolicy: 'none' };
  return { uri: signedUrl, cacheKey: storagePath };
}

type Storage = { getItem: (k: string) => Promise<string | null>; setItem: (k: string, v: string) => Promise<void> };

/** How long a clear may take before it counts as not cleared (a hanging clear must never leave photos blank). */
export const CLEAR_LIMIT_MS = 3000;

export function createPhotoCacheOwner({
  storage,
  clear,
  limitMs = CLEAR_LIMIT_MS,
  wait = (ms) => new Promise<void>((r) => setTimeout(r, ms)),
}: {
  storage: Storage;
  clear: () => Promise<boolean>;
  limitMs?: number;
  /** Injected so tests need no real waiting. */
  wait?: (ms: number) => Promise<void>;
}) {
  let current: { userId: string; done: Promise<void> } | null = null;
  let chain: Promise<void> = Promise.resolve();

  async function run(userId: string): Promise<void> {
    let remembered: string | null = null;
    try {
      remembered = await storage.getItem(PHOTO_CACHE_USER_KEY);
    } catch {
      // unreadable: treat as someone else's
    }
    if (remembered === userId) return;
    let cleared = false;
    try {
      cleared = await Promise.race([clear(), wait(limitMs).then(() => false)]);
    } catch {
      // best effort; never blocks sign-in
    }
    if (!cleared) return; // nothing remembered: the next launch (or next sign-in) clears again
    try {
      await storage.setItem(PHOTO_CACHE_USER_KEY, userId);
    } catch {
      // the next launch clears again
    }
  }

  return {
    /** Resolves once the cache is safe for `userId` to fill and show. Never rejects. */
    settle(userId: string | null): Promise<void> {
      if (!userId) return Promise.resolve();
      if (current?.userId === userId) return current.done;
      const done = chain.then(() => run(userId));
      chain = done;
      current = { userId, done };
      return done;
    },
    /** Sign out happened: the remembered id is gone, so the same user signing in again starts clean. */
    signedOut(): void {
      current = null;
    },
  };
}
