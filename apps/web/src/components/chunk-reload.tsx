'use client';

import { useEffect } from 'react';
import { reloadForMissingChunk } from '@/lib/reload-for-chunk';

/**
 * After a deploy, a tab opened earlier (an iPad left on the coach site) can ask for code that is gone, and the tap
 * that needed it silently does nothing. When that happens, load the page afresh once, which picks up the new deploy.
 * This hears only errors nobody caught. A chunk that is missing while a page is drawn is caught by that page's
 * error.tsx and never gets here: useCrashRecovery (lib/use-crash-recovery.ts) does the same there.
 */
export function ChunkReload() {
  useEffect(() => {
    const onError = (e: ErrorEvent) => void reloadForMissingChunk(e.error ?? e.message);
    const onRejection = (e: PromiseRejectionEvent) => void reloadForMissingChunk(e.reason);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);
  return null;
}
