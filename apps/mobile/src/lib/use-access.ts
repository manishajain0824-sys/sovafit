import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { fetchAccess, nextAccess, type AccessSource, type AccessStatus } from './access';
import { supabase } from './supabase';

const source: AccessSource = { read: () => supabase.rpc('my_access') };

/**
 * The signed-in client's access (coach billing step 4): read at sign-in, at launch and each time the app comes back to
 * the foreground. Starts 'active' and keeps the last answer when a read fails, so a slow or failed check never locks
 * anyone out. `recheck` reads again now (the paused screen's "Check again").
 */
export function useAccess(userId: string | null): { status: AccessStatus; recheck: () => void; checking: boolean } {
  const [status, setStatus] = useState<AccessStatus>('active');
  const [checking, setChecking] = useState(false);
  const latest = useRef(0);

  const run = useCallback(() => {
    if (!userId) return;
    const n = ++latest.current;
    setChecking(true);
    void fetchAccess(source).then((read) => {
      if (n !== latest.current) return;
      setChecking(false);
      setStatus((prev) => nextAccess(prev, read));
    });
  }, [userId]);

  useEffect(() => {
    // A new sign-in starts from 'active' again: one person's pause never carries over to the next.
    latest.current++;
    setStatus('active');
    if (!userId) return;
    run();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && run());
    return () => {
      latest.current++;
      sub.remove();
    };
  }, [userId, run]);

  return { status, recheck: run, checking };
}
