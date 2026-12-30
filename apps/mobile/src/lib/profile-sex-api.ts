// My sex, optional (8 Dec 2026): read through public.profile_sexes() (the column itself is not selectable), saved on my
// own profile row (profiles_update_own). Only shows the matching "Typical for your age" line on Metrics. Not kept on
// the phone and never sent to analytics.
import { useFocusEffect } from './use-focus-effect';
import { useCallback, useState } from 'react';
import { isProfileSex, type ProfileSex } from '@caltracker/shared';
import { supabase } from './supabase';

export async function fetchMySex(userId: string): Promise<ProfileSex | null> {
  const { data, error } = await supabase.rpc('profile_sexes', { p_people: [userId] });
  if (error) throw new Error(`profile_sexes: ${error.message}`);
  const sex = data[0]?.sex;
  return isProfileSex(sex) ? sex : null;
}

export async function saveMySex(userId: string, sex: ProfileSex | null): Promise<boolean> {
  try {
    const { error } = await supabase.from('profiles').update({ sex }).eq('id', userId);
    return !error;
  } catch {
    return false;
  }
}

/** My sex, read each time the screen comes into view. `undefined` until known (or when it can't be read). */
export function useMySex(userId: string | null): ProfileSex | null | undefined {
  const [sex, setSex] = useState<ProfileSex | null | undefined>(undefined);
  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let alive = true;
      fetchMySex(userId)
        .then((s) => alive && setSex(s))
        .catch(() => undefined);
      return () => {
        alive = false;
      };
    }, [userId]),
  );
  return sex;
}
