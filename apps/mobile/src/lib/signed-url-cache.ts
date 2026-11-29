// Signed links for private photos (community photos, profile photos), kept per storage path and reused across screens
// and app launches until shortly before they expire (build 18). iOS caches an image by its URL, and every signed link
// is a new URL, so re-signing on each launch or screen visit re-downloaded every photo. Keeping one link per path for
// its lifetime lets the image cache hit. Links are still renewed before they run out (RESIGN_AFTER_MS of the hour) and
// never kept past it. Per signed-in user (another account starts empty); the copy on the phone sits under the
// `caltracker.today.` prefix, so Sign out forgets it. Pure parts are unit tested.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { todayCacheKey } from './device-cache-keys';
import { isSignedInAs, myUserIdNow } from './me';

/** The links are made for an hour: renew a bit before they run out. */
export const RESIGN_AFTER_MS = 50 * 60 * 1000;
/** At most this many links are kept on the phone (the newest). */
export const MAX_SAVED = 400;
const VERSION = 1;
const SAVE_DELAY_MS = 800;

export type SignedEntry = { url: string; at: number };
type Entries = Map<string, SignedEntry>;

export const signedUrlsKey = (userId: string) => todayCacheKey('signedUrls', userId);
const entryKey = (bucket: string, path: string) => `${bucket}\u0000${path}`;

/** Still usable: made less than RESIGN_AFTER_MS ago (and not in the future: the clock may have moved). */
export const usable = (e: SignedEntry | undefined, now: number): e is SignedEntry => !!e && now >= e.at && now - e.at <= RESIGN_AFTER_MS;

/** The links on hand for these paths, and the paths that need signing (none yet, or about to expire). */
export function pick(entries: Entries, bucket: string, paths: readonly string[], now: number): { hits: Record<string, string>; stale: string[] } {
  const hits: Record<string, string> = {};
  const stale: string[] = [];
  for (const p of paths) {
    const e = entries.get(entryKey(bucket, p));
    if (usable(e, now)) hits[p] = e.url;
    else stale.push(p);
  }
  return { hits, stale };
}

export function serializeEntries(entries: Entries, now: number): string {
  const kept = [...entries].filter(([, e]) => usable(e, now)).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_SAVED);
  return JSON.stringify({ v: VERSION, entries: kept.map(([k, e]) => [k, e.url, e.at]) });
}

/** The saved links still usable now. Unreadable or other-shaped values count as none. */
export function parseEntries(raw: string | null, now: number): Entries {
  const out: Entries = new Map();
  if (!raw) return out;
  try {
    const v = JSON.parse(raw) as { v?: unknown; entries?: unknown } | null;
    if (!v || v.v !== VERSION || !Array.isArray(v.entries)) return out;
    for (const item of v.entries) {
      if (!Array.isArray(item)) continue;
      const [k, url, at] = item as unknown[];
      if (typeof k !== 'string' || typeof url !== 'string' || !/^https?:\/\//.test(url) || typeof at !== 'number') continue;
      const e = { url, at };
      if (usable(e, now)) out.set(k, e);
    }
  } catch {
    // none saved
  }
  return out;
}

// ---- the live store (one per app run, for the signed-in user) ----

let owner: string | null = null;
const memory: Entries = new Map();
let loading: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** Another account signed in (or signed out): start empty. */
function forOwner(): string | null {
  const id = myUserIdNow();
  if (id !== owner) {
    owner = id;
    memory.clear();
    loading = null;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
  }
  return id;
}

/** Reads the links saved on the phone once per app run (and user). Never throws. */
export function loadSaved(): Promise<void> {
  const id = forOwner();
  if (!id) return Promise.resolve();
  loading ??= AsyncStorage.getItem(signedUrlsKey(id))
    .then((raw) => {
      if (owner !== id) return;
      for (const [k, e] of parseEntries(raw, Date.now())) {
        const have = memory.get(k);
        if (!have || have.at < e.at) memory.set(k, e);
      }
    })
    .catch(() => undefined);
  return loading;
}

/** The links on hand now (memory only, no waiting) and the paths still to sign. */
export function signedNow(bucket: string, paths: readonly string[], now = Date.now()) {
  forOwner();
  return pick(memory, bucket, paths, now);
}

/** Keeps links just made, in memory at once and on the phone shortly after. */
export function remember(bucket: string, urls: Record<string, string>, at = Date.now()): void {
  const id = forOwner();
  for (const [p, url] of Object.entries(urls)) memory.set(entryKey(bucket, p), { url, at });
  if (!id || saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    // Never after Sign out or an account switch.
    if (owner !== id || !isSignedInAs(id)) return;
    void AsyncStorage.setItem(signedUrlsKey(id), serializeEntries(memory, Date.now())).catch(() => undefined);
  }, SAVE_DELAY_MS);
}

/** For the tests: forget everything held in memory. */
export function resetForTests(): void {
  owner = null;
  memory.clear();
  loading = null;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
}
