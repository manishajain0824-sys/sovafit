import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  STORED_ACCESS_TIMEOUT_MS,
  accessKey,
  fetchAccess,
  nextAccess,
  onPausedRefusal,
  parseStoredAccess,
  type AccessSource,
  type AccessStatus,
  type AccessView,
} from './access';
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
 * 'checking' (signed in, the stored answer not read yet: a local read, never the network) avoids a paused client
 * glimpsing the app on a cold start.
 */
export function useAccess(userId: string | null): { status: AccessView; recheck: () => void; checking: boolean } {
  const [status, setStatus] = useState<AccessView>(userId ? 'checking' : 'active');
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
    if (!userId) {
      setStatus('active');
      return;
    }
    setStatus('checking');
    let alive = true;
    // Never stays 'checking': no stored answer, a failed read or a hung one all mean 'active' (as before).
    const giveUp = setTimeout(() => {
      if (alive) setStatus((prev) => (prev === 'checking' ? 'active' : prev));
    }, STORED_ACCESS_TIMEOUT_MS);
    void AsyncStorage.getItem(accessKey(userId))
      .then((v) => {
        // Only if no fresher answer arrived meanwhile.
        if (alive && !answered.current) setStatus(parseStoredAccess(v));
      })
      .catch(() => {
        if (alive) setStatus((prev) => (prev === 'checking' ? 'active' : prev));
      })
      .finally(() => clearTimeout(giveUp));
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
      clearTimeout(giveUp);
      latest.current++;
      sub.remove();
      off();
    };
  }, [userId, run]);

  return { status, recheck: run, checking };
}
