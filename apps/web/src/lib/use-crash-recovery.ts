import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { reportClientError } from '@/lib/analytics/client';
import { isChunkLoadError } from './chunk-errors';
import { whenSavesSent } from './pending-saves';
import { claimChunkReload, releaseChunkReload } from './reload-for-chunk';

/** Longest the page stays blank waiting for its reload; then the error screen shows after all. */
export const RELOAD_WAIT_MS = 5000;

/**
 * For the error screens (every error.tsx, global-error.tsx). A page from before a deploy that needs code the new deploy
 * no longer has crashes while it is drawn; React hands that error to the error screen and window never hears of it. So
 * the screen itself loads the page afresh, once (claimChunkReload), after the saves still under way have been sent.
 * `reloading` is true before the first paint, so the error screen isn't shown for a moment first. It turns false again
 * when the reload doesn't happen: a save that gets no answer, or "Stay" on the browser's "Leave page?". Every other
 * crash is reported, as before.
 */
export function useCrashRecovery(error: Error & { digest?: string }, reset: () => void) {
  const [reloading, setReloading] = useState(false);
  // The same, for the report below: it runs before the state's new value is drawn.
  const leaving = useRef(false);
  useLayoutEffect(() => {
    // Before the first paint, and not while rendering: reloading is a side effect.
    leaving.current = claimChunkReload(error);
    setReloading(leaving.current);
    if (!leaving.current) return;
    const cancel = whenSavesSent(() => window.location.reload());
    const stop = () => {
      cancel();
      clearTimeout(timer);
      releaseChunkReload();
    };
    const timer = setTimeout(() => {
      stop();
      leaving.current = false;
      setReloading(false);
      reportClientError(error, 'page:boundary');
    }, RELOAD_WAIT_MS);
    return stop;
  }, [error]);
  useEffect(() => {
    if (!leaving.current) reportClientError(error, 'page:boundary');
  }, [error]);
  // The bundler remembers a chunk that failed, so drawing again can't fetch it: only a fresh page can.
  const retry = () => (isChunkLoadError(error) ? window.location.reload() : reset());
  return { reloading, retry };
}
