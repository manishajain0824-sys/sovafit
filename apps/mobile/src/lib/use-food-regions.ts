// My food regions for Add food and the Food region setting. The saved value comes from food_region_prefs (only I can read it);
// whether the phone-locale chip was already answered is kept on this phone (a "Not now" is remembered; only Yes is sent to us).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from './use-focus-effect';
import { useCallback, useState } from 'react';
import { fetchMyFoodRegions, saveMyFoodRegions } from './food-items-api';
import { deviceRegion } from './device-region';
import { keepSameRegions } from './food-search-flow';

const askedKey = (userId: string) => `caltracker.foodRegionAsked.${userId}`;

export async function markFoodRegionAsked(userId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(askedKey(userId), '1');
  } catch {
    // asking again next time is fine
  }
}

async function wasAsked(userId: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(askedKey(userId))) === '1';
  } catch {
    return false;
  }
}

/** `regions` is undefined until known; `suggest` is the phone's region code when the chip should show (never chosen, never answered). */
export function useFoodRegions(userId: string | null) {
  const [regions, setRegions] = useState<string[] | null | undefined>(undefined);
  const [suggest, setSuggest] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      let alive = true;
      void (async () => {
        try {
          const saved = await fetchMyFoodRegions(userId);
          if (!alive) return;
          setRegions((prev) => keepSameRegions(prev, saved));
          setSuggest(saved === null && !(await wasAsked(userId)) ? deviceRegion() : null);
        } catch {
          if (alive) setRegions((v) => (v === undefined ? null : v));
        }
      })();
      return () => {
        alive = false;
      };
    }, [userId]),
  );
  const save = useCallback(
    async (next: string[] | null): Promise<boolean> => {
      if (!userId) return false;
      try {
        await saveMyFoodRegions(userId, next);
        setRegions(next);
        setSuggest(null);
        return true;
      } catch {
        return false;
      }
    },
    [userId],
  );
  return { regions, suggest, save, dismissSuggest: () => setSuggest(null) };
}
