import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { reportClientError } from '@/lib/analytics/client';
import { isChunkLoadError } from './chunk-errors';
import { reloadForMissingChunk } from './reload-for-chunk';

/**
 * For the error screens (error.tsx, global-error.tsx). A page from before a deploy that needs code the new deploy no
 * longer has crashes while it is drawn; React hands that error to the error screen and window never hears of it. So the
 * screen itself loads the page afresh, once (reloadForMissingChunk). `reloading` is true before the first paint, so
 * the error screen isn't shown for a moment first. Every other crash is reported, as before.
 */
export function useCrashRecovery(error: Error & { digest?: string }, reset: () => void) {
  const [reloading, setReloading] = useState(false);
  // The same, for the report below: it runs before the state's new value is drawn.
  const leaving = useRef(false);
  useLayoutEffect(() => {
    // Before the first paint, and not while rendering: reloading is a side effect.
    if ((leaving.current = reloadForMissingChunk(error))) setReloading(true);
  }, [error]);
  useEffect(() => {
    if (!leaving.current) reportClientError(error, 'page:boundary');
  }, [error]);
  // The bundler remembers a chunk that failed, so drawing again can't fetch it: only a fresh page can.
  const retry = () => (isChunkLoadError(error) ? window.location.reload() : reset());
  return { reloading, retry };
}
