import { isChunkLoadError, shouldReloadForChunk } from './chunk-errors';

const KEY = 'ct-chunk-reload-at';
/** At most one reload per page load, however many chunk errors arrive before it happens. */
let reloading = false;

/**
 * Loads the page afresh when `error` means "this tab is from before a deploy and needs code that is gone". Returns
 * true when a reload is on its way. At most one per CHUNK_RELOAD_WINDOW_MS (kept in sessionStorage), and none when
 * that storage is blocked: the time of the last reload can't be kept then, so a chunk that is really missing would
 * reload the page forever. Drafts kept in the browser's storage survive it.
 */
export function reloadForMissingChunk(error: unknown): boolean {
  if (!isChunkLoadError(error)) return false;
  if (reloading) return true;
  try {
    const saved = window.sessionStorage.getItem(KEY);
    const now = Date.now();
    if (!shouldReloadForChunk(saved === null ? null : Number(saved), now)) return false;
    window.sessionStorage.setItem(KEY, String(now));
  } catch {
    return false;
  }
  reloading = true;
  window.location.reload();
  return true;
}
