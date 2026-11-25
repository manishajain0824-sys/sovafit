// "Lock-screen card" on Profile: whether a workout shows on the lock screen (default on). Kept on the phone, per user.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { parseLockCardPref } from './lock-card-model';
import { useSession } from './session';

const key = (userId: string) => `caltracker.lockCard.${userId}`;

type Listener = (userId: string, on: boolean) => void;
const listeners = new Set<Listener>();

/** The choice (null until read) and a setter that saves it and tells every screen. */
export function useLockCardPref(): { on: boolean | null; set: (on: boolean) => Promise<void> } {
  const userId = useSession().session?.user.id ?? null;
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    AsyncStorage.getItem(key(userId))
      .then((raw) => alive && setOn(parseLockCardPref(raw)))
      .catch(() => alive && setOn(true));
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
      for (const l of [...listeners]) l(userId, next);
      await AsyncStorage.setItem(key(userId), next ? 'on' : 'off').catch(() => undefined);
    },
    [userId],
  );
  return { on, set };
}
