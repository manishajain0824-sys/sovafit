import { Alert } from 'react-native';
import { recipeShareState } from '@caltracker/shared';
import { Toast } from '@/components/ui';
import { STOP_SHARING, shareRow } from '@/lib/recipe-share-logic';
import { useCommunity } from '@/lib/use-community';
import { useCommunityRecipes } from '@/lib/use-new-stickers';
import { useRecipeShare } from '@/lib/use-recipe-share';
import type { RecipeItem } from '@/lib/recipes-logic';
import { RecipeShareRow } from './recipe-share-row';
import { RecipeShareSheet } from './recipe-share-sheet';

/**
 * The recipe page's three pieces of sharing: the row in the top card, the confirm sheet and the toast. All null unless
 * sharing is switched on, the recipe is mine and I'm in my coach's community.
 */
export function useRecipeSharing(recipe: RecipeItem | null, me: string | null) {
  const on = useCommunityRecipes();
  const { community, removed } = useCommunity();
  const mine = on && recipe !== null && recipe.ownerRole === 'client' && recipe.ownerId === me && community !== null && !removed;
  const { view, actions } = useRecipeShare(me, mine ? recipe.id : null, recipe?.updatedAt ?? null);
  if (!mine || !actions || !view.info) return { row: null, sheet: null, toast: null };

  const { state } = recipeShareState({ updatedAt: recipe.updatedAt, isSavedCopy: view.info.isSavedCopy, reshareBlocked: view.info.reshareBlocked }, view.info.shares);
  const row = shareRow({ state, offline: view.offline, failure: view.failure });
  // A stop that failed was already confirmed.
  const stop = () => {
    if (view.failure?.action === 'stop') return void actions.stop();
    Alert.alert(STOP_SHARING.title, STOP_SHARING.body, [
      { text: 'Cancel', style: 'cancel' },
      { text: STOP_SHARING.confirm, style: 'destructive', onPress: () => void actions.stop() },
    ]);
  };
  return {
    row: row ? <RecipeShareRow row={row} busy={view.busy !== null} onShare={actions.openSheet} onUpdate={() => void actions.update()} onStop={stop} /> : null,
    sheet: (
      <RecipeShareSheet
        visible={view.sheetOpen}
        hasPhoto={!!recipe.photo}
        busy={view.busy === 'share'}
        error={view.sheetError}
        onShare={(words) => void actions.share(words)}
        onClose={actions.closeSheet}
      />
    ),
    toast: view.toast ? <Toast message={view.toast} onHide={actions.hideToast} testID="recipe-share-toast" /> : null,
  };
}
