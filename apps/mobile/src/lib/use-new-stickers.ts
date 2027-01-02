import AsyncStorage from '@react-native-async-storage/async-storage';
import { communityRecipesOn } from '@caltracker/shared';
import { useEffect, useState } from 'react';
import { COMMUNITY_RECIPES_KEY, NEW_STICKERS_KEY, STICKER_SET2_KEY, newStickersOn, parseNewStickers, stickerSet2On } from './new-stickers';
import { supabase } from './supabase';

/**
 * One app_config gate, remembered on the phone: starts from the last answer this phone saw (off the first time), then
 * asks app_config once per app run. A failed read keeps the last answer.
 */
function gateHook(storageKey: string, column: string, rule: (row: unknown) => boolean): () => boolean {
  let known: boolean | null = null;
  return function useGate(): boolean {
    const [on, setOn] = useState<boolean>(known ?? false);
    useEffect(() => {
      let alive = true;
      void (async () => {
        if (known === null) {
          const saved = parseNewStickers(await AsyncStorage.getItem(storageKey).catch(() => null));
          if (known === null && alive) setOn(saved);
        }
        const { data, error } = await supabase.from('app_config').select(`ios_min_build, ${column}`).maybeSingle();
        if (error || !data) return;
        known = rule(data);
        await AsyncStorage.setItem(storageKey, String(known)).catch(() => undefined);
        if (alive) setOn(known);
      })().catch(() => undefined);
      return () => {
        alive = false;
      };
    }, []);
    return on;
  };
}

/** Whether the dinosaurs and Legends are granted yet (new-stickers.ts). */
export const useNewStickers = gateHook(NEW_STICKERS_KEY, 'new_stickers_min_build', newStickersOn);

/** Whether sticker set 2 is granted yet (app_config.sticker_set2_min_build; null, as it ships, is off). */
export const useStickerSet2 = gateHook(STICKER_SET2_KEY, 'sticker_set2_min_build', stickerSet2On);

/** Whether recipes can be shared yet (app_config.community_recipes_min_build; null, as it ships, is off). */
export const useCommunityRecipes = gateHook(COMMUNITY_RECIPES_KEY, 'community_recipes_min_build', communityRecipesOn);
