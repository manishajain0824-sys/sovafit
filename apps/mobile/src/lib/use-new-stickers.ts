import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { NEW_STICKERS_KEY, newStickersOn, parseNewStickers } from './new-stickers';
import { supabase } from './supabase';

let known: boolean | null = null;

/**
 * Whether the dinosaurs and Legends are granted yet (new-stickers.ts). Starts from the last answer this phone saw
 * (off the first time), then asks app_config once per app run. A failed read keeps the last answer.
 */
export function useNewStickers(): boolean {
  const [on, setOn] = useState<boolean>(known ?? false);
  useEffect(() => {
    let alive = true;
    void (async () => {
      if (known === null) {
        const saved = parseNewStickers(await AsyncStorage.getItem(NEW_STICKERS_KEY).catch(() => null));
        if (known === null && alive) setOn(saved);
      }
      const { data, error } = await supabase.from('app_config').select('ios_min_build, new_stickers_min_build').maybeSingle();
      if (error || !data) return;
      known = newStickersOn(data);
      await AsyncStorage.setItem(NEW_STICKERS_KEY, String(known)).catch(() => undefined);
      if (alive) setOn(known);
    })().catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return on;
}
