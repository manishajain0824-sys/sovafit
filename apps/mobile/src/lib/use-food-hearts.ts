import { useCallback, useState } from 'react';
import { foodErrorMessage } from '@caltracker/shared';
import { FoodCallError, fetchFavouriteFoods, removeFavourite, saveFavourite, type ListedFood } from './food-items-api';
import { listWrites } from './list-writes';

export type HeartAmount = { servingLabel: string; quantity: number };

/** The Favorites list for a page coming into view: read after what another page is still saving. */
export const readHearts = (me: string): Promise<ListedFood[]> => listWrites.settled().then(() => fetchFavouriteFoods(me));

/** Saves or removes one favorite, then reads the list again. */
export async function saveHeart(
  api: { save: () => Promise<void>; remove: () => Promise<void>; read: () => Promise<ListedFood[]> },
  on: boolean,
): Promise<{ favs: ListedFood[] } | { error: string }> {
  try {
    await (on ? api.save() : api.remove());
    return { favs: await api.read() };
  } catch (e) {
    return { error: foodErrorMessage(e instanceof FoodCallError ? e.code : null, e instanceof FoodCallError && e.noSignal) };
  }
}

/** The hearts on food rows, the same on the main Add food page and on Search foods: they change at once and save behind it. */
export function useFoodHearts(me: string | null, onError: (text: string | null) => void) {
  // Favorites (food_favourites, newest first). null = not read yet.
  const [favs, setFavs] = useState<ListedFood[] | null>(null);
  const [override, setOverride] = useState<Record<string, boolean>>({});
  const isFav = useCallback((foodId: string) => override[foodId] ?? (favs ?? []).some((x) => x.dbFoodId === foodId), [favs, override]);
  return {
    favs,
    isFav,
    /** A fresh read of the list replaces what the taps said. */
    setRead: (read: ListedFood[] | null): void => {
      setFavs(read);
      setOverride({});
    },
    toggle: async (foodId: string, versionId: string, amount: HeartAmount): Promise<void> => {
      if (!me) return;
      const on = !isFav(foodId);
      setOverride((o) => ({ ...o, [foodId]: on }));
      onError(null);
      const r = await saveHeart(
        {
          save: () => listWrites.track(saveFavourite(me, versionId, amount.servingLabel, amount.quantity)),
          remove: () => listWrites.track(removeFavourite(me, versionId)),
          read: () => fetchFavouriteFoods(me),
        },
        on,
      );
      if ('favs' in r) setFavs(r.favs);
      else onError(r.error);
      setOverride((o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== foodId)));
    },
  };
}
