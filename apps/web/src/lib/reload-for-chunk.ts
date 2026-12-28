import { isChunkLoadError, shouldReloadForChunk } from './chunk-errors';

const KEY = 'ct-chunk-reload-at';
/** At most one reload per page load, however many chunk errors arrive before it happens. */
let claimed = false;

/**
 * True when `error` means "this tab is from before a deploy and needs code that is gone" and the page should load
 * itself afresh; the caller then does so, or calls releaseChunkReload. At most one per CHUNK_RELOAD_WINDOW_MS (kept in
 * sessionStorage), and none when that storage is blocked: the time of the last reload can't be kept then, so a chunk
 * that is really missing would reload the page forever.
 */
export function claimChunkReload(error: unknown): boolean {
  if (claimed || !isChunkLoadError(error)) return false;
  try {
    const saved = window.sessionStorage.getItem(KEY);
    const now = Date.now();
    if (!shouldReloadForChunk(saved === null ? null : Number(saved), now)) return false;
    window.sessionStorage.setItem(KEY, String(now));
  } catch {
    return false;
  }
  claimed = true;
  return true;
}

/** The reload didn't happen: a later chunk error may ask for one again (after the same waiting time). */
export function releaseChunkReload(): void {
  claimed = false;
}
