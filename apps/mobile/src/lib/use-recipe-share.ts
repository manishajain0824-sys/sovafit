import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { fetchRecipeShare, shareRecipe, stopSharedRecipe, updateSharedRecipe } from './community-recipes-api';
import { NO_SHARE_VIEW, createRecipeShareController, type RecipeShareController, type ShareView } from './recipe-share-controller';
import { useFocusEffect } from './use-focus-effect';

/** While there is no signal the share is read again this often, so the row comes back by itself. */
const OFFLINE_RETRY_MS = 5000;

/**
 * The sharing of one recipe of mine. `recipeId` is null when there is nothing to share (not mine, sharing not switched
 * on, or I'm not in the community): then nothing is read. Read again each time the page is shown and after a save.
 */
export function useRecipeShare(userId: string | null, recipeId: string | null, updatedAt: string | null): { view: ShareView; actions: RecipeShareController | null } {
  const [held, setHeld] = useState<{ controller: RecipeShareController; recipeId: string } | null>(null);
  const [view, setView] = useState(NO_SHARE_VIEW);

  useEffect(() => {
    if (!userId || !recipeId) return undefined;
    const controller = createRecipeShareController(
      {
        load: () => fetchRecipeShare(userId, recipeId),
        share: (postId, body) => shareRecipe(recipeId, postId, body),
        update: updateSharedRecipe,
        stop: stopSharedRecipe,
      },
      randomUUID,
    );
    const stop = controller.subscribe(setView);
    setHeld({ controller, recipeId });
    return () => {
      stop();
      setHeld(null);
      setView(NO_SHARE_VIEW);
    };
  }, [userId, recipeId]);

  const actions = held && held.recipeId === recipeId ? held.controller : null;

  useFocusEffect(
    useCallback(() => {
      void actions?.load();
    }, [actions, updatedAt]),
  );

  useEffect(() => {
    if (!actions) return undefined;
    const back = AppState.addEventListener('change', (s) => {
      if (s === 'active') void actions.load();
    });
    return () => back.remove();
  }, [actions]);

  useEffect(() => {
    if (!actions || !view.offline) return undefined;
    const t = setInterval(() => void actions.load(), OFFLINE_RETRY_MS);
    return () => clearInterval(t);
  }, [actions, view.offline]);

  return { view: actions ? view : NO_SHARE_VIEW, actions };
}
