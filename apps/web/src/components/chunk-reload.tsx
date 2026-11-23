'use client';

import { useEffect } from 'react';
import { isChunkLoadError, shouldReloadForChunk } from '@/lib/chunk-errors';

const KEY = 'ct-chunk-reload-at';

/**
 * After a deploy, a tab opened earlier (an iPad left on the coach site) can ask for code that is gone, and the tap
 * that needed it silently does nothing. When that happens, load the page afresh once, which picks up the new deploy.
 * At most one reload per CHUNK_RELOAD_WINDOW_MS, so a chunk that is really broken can't cause a reload loop.
 */
export function ChunkReload() {
  useEffect(() => {
    const recover = (error: unknown) => {
      if (!isChunkLoadError(error)) return;
      let last: number | null = null;
      try {
        const saved = window.sessionStorage.getItem(KEY);
        last = saved === null ? null : Number(saved);
      } catch {
        // Storage blocked: still reload; the browser's own reload limits apply.
      }
      const now = Date.now();
      if (!shouldReloadForChunk(last, now)) return;
      try {
        window.sessionStorage.setItem(KEY, String(now));
      } catch {
        // As above.
      }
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
