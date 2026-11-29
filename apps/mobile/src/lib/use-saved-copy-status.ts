// "Updating…" / Offline beside a screen's title while it shows its saved copy (build 18), with the 15 s cap: a fresh
// read still on its way after UPDATING_CAP_MS shows the Offline pill instead (no error card); if it lands later, the
// fresh data replaces the saved copy and the pill goes.
import { useEffect, useRef, useState } from 'react';
import { createUpdatingCap, savedCopyStatus, UPDATING_CAP_MS } from './offline-pill';

export function useSavedCopyStatus(p: { fromSaved: boolean; loading: boolean; offline: boolean }, ms: number = UPDATING_CAP_MS) {
  const [timedOut, setTimedOut] = useState(false);
  const capRef = useRef<ReturnType<typeof createUpdatingCap> | null>(null);
  capRef.current ??= createUpdatingCap(setTimedOut, ms);
  const updating = savedCopyStatus({ ...p, timedOut: false }) === 'updating';
  useEffect(() => {
    capRef.current?.set(updating);
  }, [updating]);
  useEffect(() => () => capRef.current?.dispose(), []);
  return savedCopyStatus({ ...p, timedOut: timedOut && updating });
}
