import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { accessKey, fetchAccess, nextAccess, onPausedRefusal, parseStoredAccess, type AccessSource, type AccessStatus } from './access';
import { supabase } from './supabase';

const source: AccessSource = { read: () => supabase.rpc('my_access') };

const store = (userId: string, status: AccessStatus) => {
  void AsyncStorage.setItem(accessKey(userId), status).catch(() => undefined);
};

/**
 * The signed-in client's access (coach billing step 4). Starts from the answer this phone saw last (so a paused client
 * opening the app offline sees the paused screen at once), then reads my_access at sign-in, at launch, each time the app
 * comes back to the foreground, and whenever a send is refused with client_paused (which also shows the paused screen
 * straight away). A failed read keeps the last answer. `recheck` reads again now (the paused screen's "Check again").
 */
export function useAccess(userId: string | null): { status: AccessStatus; recheck: () => void; checking: boolean } {
  const [status, setStatus] = useState<AccessStatus>('active');
  const [checking, setChecking] = useState(false);
  const latest = useRef(0);
  // Whether the server (or a refused send) has answered since sign-in: the stored answer must not overwrite it.
  const answered = useRef(false);

  const run = useCallback(() => {
    if (!userId) return;
    const n = ++latest.current;
    setChecking(true);
    void fetchAccess(source).then((read) => {
      if (n !== latest.current) return;
      setChecking(false);
      if (read !== null) {
        answered.current = true;
        store(userId, read);
      }
      setStatus((prev) => nextAccess(prev, read));
    });
  }, [userId]);

  useEffect(() => {
    // A new sign-in starts from that person's own last answer: one person's pause never carries over to the next.
    latest.current++;
    answered.current = false;
    setStatus('active');
    if (!userId) return;
    let alive = true;
    void AsyncStorage.getItem(accessKey(userId))
      .then((v) => {
        // Only if no fresher answer arrived meanwhile.
        if (alive && !answered.current) setStatus(parseStoredAccess(v));
      })
      .catch(() => undefined);
    run();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && run());
    const off = onPausedRefusal(() => {
      answered.current = true;
      store(userId, 'paused');
      setStatus('paused');
      run();
    });
    return () => {
      alive = false;
      latest.current++;
      sub.remove();
      off();
    };
  }, [userId, run]);

  return { status, recheck: run, checking };
}
