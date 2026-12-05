import { useCallback, useEffect, useRef, useState } from 'react';

/** How long "Scan saved" stays, and when the finished task leaves the list (after the note is read). */
export const SCAN_SAVED_MS = 3000;
export const SCAN_TASK_LEAVES_MS = 1500;

/**
 * "Scan saved" after an InBody scan saved from a task: the note shows at once, and the task (now done on the server)
 * leaves a moment later, so the client sees the confirmation before the row goes.
 */
export function useScanSaved(reload: () => void): { saved: boolean; onSaved: () => void } {
  const [saved, setSaved] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const onSaved = useCallback(() => {
    timers.current.forEach(clearTimeout);
    setSaved(true);
    timers.current = [setTimeout(reload, SCAN_TASK_LEAVES_MS), setTimeout(() => setSaved(false), SCAN_SAVED_MS)];
  }, [reload]);
  return { saved, onSaved };
}
