'use client';

import { useEffect } from 'react';
import { isChunkLoadError, shouldReloadForChunk } from '@/lib/chunk-errors';

const KEY = 'ct-chunk-reload-at';
/** At most one reload per page load, however many chunk errors arrive before it happens. */
let reloading = false;

/**
 * After a deploy, a tab opened earlier (an iPad left on the coach site) can ask for code that is gone, and the tap
 * that needed it silently does nothing. When that happens, load the page afresh once, which picks up the new deploy.
 * At most one reload per CHUNK_RELOAD_WINDOW_MS (kept in sessionStorage), and none when that storage is blocked, so a
 * chunk that is really broken can't cause a reload loop.
 */
export function ChunkReload() {
  useEffect(() => {
    const recover = (error: unknown) => {
      if (reloading || !isChunkLoadError(error)) return;
      try {
        const saved = window.sessionStorage.getItem(KEY);
        const now = Date.now();
        if (!shouldReloadForChunk(saved === null ? null : Number(saved), now)) return;
        window.sessionStorage.setItem(KEY, String(now));
      } catch {
        // Storage blocked: the time of the last reload can't be kept across loads, so a chunk that is really missing
        // would reload the page forever. Better not to reload at all.
        return;
      }
      reloading = true;
      window.location.reload();
    };
    const onError = (e: ErrorEvent) => recover(e.error ?? e.message);
    const onRejection = (e: PromiseRejectionEvent) => recover(e.reason);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  return null;
}
