// For the pages outside the Shopping list screen: the list button's count and a recipe's place on the list. Both show
// the shared copy (shopping-store) and read it again only when it is missing or old.
import { useCallback } from 'react';
import { FoodCallError } from './food-items-api';
import { useSession } from './session';
import { useFocusEffect } from './use-focus-effect';
import { addRecipeToList, ensureShopping, openCountOf, savedServingsOf, shoppingErrorText, shoppingKey, useShoppingSnapshot, type ShoppingData } from './shopping-store';

function useShoppingData(): { userId: string | null; workspaceId: string | null; data: ShoppingData | null } {
  const { session, workspace } = useSession();
  const userId = session?.user.id ?? null;
  const workspaceId = workspace?.workspaceId ?? null;
  const snap = useShoppingSnapshot(userId && workspaceId ? shoppingKey(userId, workspaceId) : null);
  useFocusEffect(
    useCallback(() => {
      if (userId && workspaceId) void ensureShopping(userId, workspaceId);
    }, [userId, workspaceId]),
  );
  return { userId, workspaceId, data: snap.data };
}

/** Items still to buy on the list, for the Shopping list button's badge; null until the list has been read. */
export function useShoppingCount(): number | null {
  const { data } = useShoppingData();
  return data ? openCountOf(data) : null;
}

/**
 * A recipe page's view of the list: the servings it is on the list with (null: not on it), and adding it at the
 * stepper's servings. Adding again replaces; a failure comes back as the text to show, with nothing changed.
 */
export function useRecipeOnList(recipeId: string): {
  savedServings: number | null;
  add: (servings: number) => Promise<{ ingredients: number } | { error: string }>;
} {
  const { userId, workspaceId, data } = useShoppingData();
  const add = useCallback(
    async (servings: number) => {
      try {
        if (!userId || !workspaceId) throw new FoodCallError(null, false);
        return await addRecipeToList(userId, workspaceId, recipeId, servings);
      } catch (e) {
        return { error: e instanceof FoodCallError && e.code === '54000' ? 'A list can hold up to 50 recipes. Remove one to add another.' : shoppingErrorText(e) };
      }
    },
    [userId, workspaceId, recipeId],
  );
  return { savedServings: data ? savedServingsOf(data, recipeId) : null, add };
}
