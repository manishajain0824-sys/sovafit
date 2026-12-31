import { useFocusEffect } from './use-focus-effect';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FoodCallError } from './food-items-api';
import { readFavs, writeFavs, writeSeenAt } from './recipe-local';
import { readSeenAtWithBaseline } from './recipe-seen';
import { fetchMealShareTimes, fetchRecipes } from './recipes-api';
import { toggleFavourite, type RecipeItem } from './recipes-logic';
import { useSession } from './session';

export type RecipesState = {
  recipes: RecipeItem[];
  /** When each of my coach's Meals became mine, by Meal id (the Meals themselves come with the food data). */
  mealSharedAt: Readonly<Record<string, string>>;
  favourites: ReadonlySet<string>;
  /** When I last looked at the list, as it was when this screen opened (so "Just shared" stays until I leave). */
  seenAt: string | null;
  status: 'loading' | 'ready' | 'offline' | 'failed';
  reload: () => Promise<void>;
  toggleStar: (id: string) => void;
};

/**
 * My recipes (own and shared by my coach), my stars and the last look. Reloads each time the screen is shown. The
 * last-look time is moved forward when the screen is left, not on opening, so "Just shared" shows while I read the list.
 */
export function useRecipes(): RecipesState {
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const [recipes, setRecipes] = useState<RecipeItem[]>([]);
  const [mealSharedAt, setMealSharedAt] = useState<Record<string, string>>({});
  const [favourites, setFavourites] = useState<ReadonlySet<string>>(new Set());
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const [status, setStatus] = useState<RecipesState['status']>('loading');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (!userId || !workspaceId) return;
    try {
      // Without the Meal times the list still shows; only "Just shared" and their order are missing.
      const [list, meals] = await Promise.all([fetchRecipes(userId, workspaceId), fetchMealShareTimes(userId, workspaceId).catch(() => null)]);
      if (!alive.current) return;
      if (meals) setMealSharedAt(meals);
      setRecipes(list);
      setStatus('ready');
    } catch (e) {
      if (alive.current) setStatus(e instanceof FoodCallError && e.noSignal ? 'offline' : 'failed');
    }
  }, [userId, workspaceId]);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return undefined;
      let opened = true;
      void Promise.all([readFavs(userId), (workspaceId ? readSeenAtWithBaseline(userId, workspaceId) : Promise.resolve(null)).catch(() => null)]).then(([f, s]) => {
        if (!opened || !alive.current) return;
        setFavourites(f);
        setSeenAt(s);
      });
      void reload();
      return () => {
        opened = false;
        void writeSeenAt(userId, new Date().toISOString());
      };
    }, [userId, workspaceId, reload]),
  );

  const toggleStar = useCallback(
    (id: string) => {
      if (!userId) return;
      setFavourites((prev) => {
        const next = toggleFavourite(prev, id);
        void writeFavs(userId, next);
        return next;
      });
    },
    [userId],
  );

  return { recipes, mealSharedAt, favourites, seenAt, status, reload, toggleStar };
}
