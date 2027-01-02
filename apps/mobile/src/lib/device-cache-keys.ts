// The keys of what this phone saves for an account and forgets on Sign out. Pure, so it is unit tested.
import { APPEARANCE_KEY } from '../theme/appearance';
import { COMMUNITY_RECIPES_KEY, NEW_STICKERS_KEY, STICKER_SET2_KEY } from './new-stickers';

/** Every copy the Today tab saves starts with this (name, posts per community, PRs per coach). */
export const TODAY_CACHE_PREFIX = 'caltracker.today.';

/** One Today copy for this user: `caltracker.today.<what>.<userId>`. */
export const todayCacheKey = (what: string, userId: string) => `${TODAY_CACHE_PREFIX}${what}.${userId}`;

/** This user's saved food log copies (one per coach): `caltracker.food.<userId>.<workspaceId>`. Not the send queue. */
export const foodCachePrefix = (userId: string) => `caltracker.food.${userId}.`;

/** This user's copy of their notification settings (read offline, e.g. for the still-training switch). */
export const notificationPrefsKey = (userId: string) => `caltracker.notificationPrefs.${userId}`;

/** This user's Progress copies (training summary per coach, the remembered exercise): `caltracker.progressHub.<userId>.…`. */
export const progressCachePrefix = (userId: string) => `caltracker.progressHub.${userId}.`;

/** The posts this user reported on this phone: hidden from their feed straight away (`caltracker.community.reported.<userId>`). */
export const reportedPostsKey = (userId: string) => `caltracker.community.reported.${userId}`;

/** Every key the app saves starts with this. */
export const APP_KEY_PREFIX = 'caltracker.';

/** The last year this phone played the Happy New Year greeting (once a year per phone, whoever is signed in). */
export const NEW_YEAR_KEY = 'caltracker.newYearGreeted';

/**
 * The only saved keys that belong to the phone, not to an account, so Sign out keeps them: the Appearance setting and
 * the last app_config on/off answers, and the year greeted. Nothing personal may be stored under these.
 */
export const DEVICE_SETTING_KEYS: ReadonlySet<string> = new Set([APPEARANCE_KEY, NEW_STICKERS_KEY, STICKER_SET2_KEY, NEW_YEAR_KEY, COMMUNITY_RECIPES_KEY]);

/**
 * The saved keys Sign out and Delete account remove: every key under the app prefix except the phone-wide settings,
 * whoever they belong to. That includes the send queues (messages, meals, form answers, finished workouts) and the
 * workout in progress: a shared or handed-on phone must not keep the last account's health data, and a deleted
 * account's queue could never be sent anyway. A new kind of saved key is covered by default (storage-keys.test.ts
 * checks every key the source spells). The session itself (`sb-…`) is removed by supabase signOut.
 */
export function keysToForget(allKeys: readonly string[]): string[] {
  return allKeys.filter((k) => k.startsWith(APP_KEY_PREFIX) && !DEVICE_SETTING_KEYS.has(k));
}

/** Queues of things still waiting to be sent: the message outbox, meals, form answers and finished workouts. */
const UNSENT_QUEUE = /^caltracker\.(messageOutbox|foodQueue|formQueue)\.|^caltracker\.activeLog\.[^.]+\.pending$/;
/** The active workout slot: the workout in progress, or one just finished and not yet confirmed by the server. */
const ACTIVE_SLOT = /^caltracker\.activeLog\.[^.]+$/;
/** Workouts kept aside because this version could not read them (or an AMRAP in them): a list of raw strings, or one raw value. */
const KEPT_ASIDE = /^caltracker\.activeLog\.[^.]+(\.pending)?\.corrupt$/;

/**
 * How many items Sign out would delete that aren't safely on the server: queued messages, meals, form answers and
 * finished workouts, plus the workout in the active slot (in progress, or finished and not yet confirmed).
 * Unreadable values count as none.
 */
export function unsentCount(entries: readonly (readonly [string, string | null])[]): number {
  let n = 0;
  for (const [key, value] of entries) {
    if (value === null) continue;
    if (KEPT_ASIDE.test(key)) {
      try {
        const kept: unknown = JSON.parse(value);
        n += Array.isArray(kept) ? kept.length : 1;
      } catch {
        n += 1; // an older raw value that is not JSON is still one kept workout
      }
      continue;
    }
    const queue = UNSENT_QUEUE.test(key);
    if (!queue && !ACTIVE_SLOT.test(key)) continue;
    try {
      const parsed: unknown = JSON.parse(value);
      if (queue && Array.isArray(parsed)) n += parsed.length;
      else if (!queue && typeof parsed === 'object' && parsed !== null && 'log' in parsed) n += 1;
    } catch {
      // not a value we can read
    }
  }
  return n;
}
