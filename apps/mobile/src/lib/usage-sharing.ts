// "Share anonymous usage statistics" (Profile): read and saved in the account, applied to analytics on this phone.
// The rules are in usage-sharing-logic.ts.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { holdUsageSharing, setUsageSharing } from './analytics/client';
import { useSession } from './session';
import { supabase } from './supabase';
import { createSignInWatcher, formatShareUsage, parseShareUsage, shareUsageKey, syncUsageSharing } from './usage-sharing-logic';

async function fetchShareUsage(userId: string): Promise<boolean> {
  const { data, error } = await supabase.from('privacy_prefs').select('share_usage').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`privacy_prefs: ${error.message}`);
  return data?.share_usage ?? true;
}

type Listener = (userId: string, on: boolean) => void;
const listeners = new Set<Listener>();

function tell(userId: string, on: boolean) {
  for (const l of [...listeners]) l(userId, on);
}

/** Sign-in and every launch: applies this person's switch to analytics (the phone's copy first, then the account's). */
export function applyUsageSharingFor(userId: string): Promise<boolean | null> {
  return syncUsageSharing(userId, {
    getItem: (k) => AsyncStorage.getItem(k),
    setItem: (k, v) => AsyncStorage.setItem(k, v),
    fetchRemote: fetchShareUsage,
    apply: (on) => {
      setUsageSharing(on);
      tell(userId, on);
    },
  });
}

/**
 * Started once by the analytics provider. Supabase calls this before React sees the new session, so a newly signed-in
 * person's screens can't send anything before their answer is applied (analytics start held at launch, too).
 */
export function watchUsageSharing(): () => void {
  const onUser = createSignInWatcher({
    hold: holdUsageSharing,
    signedOut: () => setUsageSharing(true),
    sync: (userId) => void applyUsageSharingFor(userId),
  });
  const { data } = supabase.auth.onAuthStateChange((_event, session) => onUser(session?.user.id ?? null));
  return () => data.subscription.unsubscribe();
}

/**
 * The switch for the Profile screen (null until known) and a setter: it saves to the account first, then stops or
 * starts analytics. A failed save leaves everything as it was and throws.
 */
export function useShareUsage(): { on: boolean | null; set: (on: boolean) => Promise<void> } {
  const userId = useSession().session?.user.id ?? null;
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    AsyncStorage.getItem(shareUsageKey(userId))
      .then((raw) => {
        const cached = parseShareUsage(raw);
        if (alive && cached !== null) setOn((cur) => cur ?? cached);
      })
      .catch(() => undefined);
    fetchShareUsage(userId)
      .then((remote) => alive && setOn(remote))
      .catch(() => alive && setOn((cur) => cur ?? true));
    const l: Listener = (who, next) => {
      if (alive && who === userId) setOn(next);
    };
    listeners.add(l);
    return () => {
      alive = false;
      listeners.delete(l);
    };
  }, [userId]);
  const set = useCallback(
    async (next: boolean) => {
      if (!userId) return;
      const { error } = await supabase.rpc('set_share_usage', { p_on: next });
      if (error) throw new Error(`set_share_usage: ${error.message}`);
      setUsageSharing(next);
      tell(userId, next);
      await AsyncStorage.setItem(shareUsageKey(userId), formatShareUsage(next)).catch(() => undefined);
    },
    [userId],
  );
  return { on, set };
}
