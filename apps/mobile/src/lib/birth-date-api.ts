// My date of birth (age gate, 8 Dec 2026): read through public.birth_dates() (the column itself is not selectable),
// saved on my own profile row (profiles_update_own; the database refuses under 18). Not kept on the phone and never
// sent to analytics.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from './use-focus-effect';
import { useCallback, useState } from 'react';
import type { IsoDate } from '@caltracker/shared';
import { supabase } from './supabase';

/** The Today card "Add your date of birth", put away with ×: never shown again for this account on this phone. */
export const dobCardDismissKey = (userId: string) => `caltracker.dobCardDismissed.${userId}`;

export async function fetchMyBirthDate(userId: string): Promise<IsoDate | null> {
  const { data, error } = await supabase.rpc('birth_dates', { p_people: [userId] });
  if (error) throw new Error(`birth_dates: ${error.message}`);
  return data[0]?.date_of_birth ?? null;
}

export type SaveBirthDate = { ok: true } | { ok: false; reason: 'under_18' | 'failed' };

export async function saveMyBirthDate(userId: string, date: IsoDate): Promise<SaveBirthDate> {
  try {
    const { error } = await supabase.from('profiles').update({ date_of_birth: date }).eq('id', userId);
    if (!error) return { ok: true };
    return { ok: false, reason: error.hint === 'under_18' ? 'under_18' : 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

/** My date of birth, read each time the screen comes into view. `undefined` until known (or when it can't be read). */
export function useMyBirthDate(userId: string | null): IsoDate | null | undefined {
  const [dob, setDob] = useState<IsoDate | null | undefined>(undefined);
  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let alive = true;
      fetchMyBirthDate(userId)
        .then((d) => alive && setDob(d))
        .catch(() => undefined);
      return () => {
        alive = false;
      };
    }, [userId]),
  );
  return dob;
}

export async function readDobCardDismissed(userId: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(dobCardDismissKey(userId))) === '1';
  } catch {
    return false;
  }
}

export function dismissDobCard(userId: string): void {
  void AsyncStorage.setItem(dobCardDismissKey(userId), '1').catch(() => undefined);
}
