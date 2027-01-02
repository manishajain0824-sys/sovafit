import { useCallback, useState } from 'react';
import { RecipeShareError } from './community-recipes-api';
import { fetchSharedRecipes, type SavedCopies, type SharedRecipe } from './shared-recipes-api';
import type { ReadStatus } from './shared-recipes-logic';
import { useCommunity } from './use-community';
import { useFocusEffect } from './use-focus-effect';

const NONE: { shares: SharedRecipe[]; copies: SavedCopies; status: ReadStatus } = { shares: [], copies: {}, status: 'loading' };

/** Members' shared recipes for the Shared tab, read again each time the screen is in front. Off until `enabled`. */
export function useSharedRecipes(enabled: boolean, me: string) {
  const { community, ready, offline } = useCommunity();
  const communityId = community?.id ?? null;
  const [state, setState] = useState(NONE);
  const load = useCallback(async () => {
    if (!enabled || !communityId) return;
    try {
      const got = await fetchSharedRecipes(communityId, me);
      setState({ ...got, status: 'ready' });
    } catch (e) {
      // What was read before stays on screen.
      setState((s) => ({ ...s, status: e instanceof RecipeShareError && e.noSignal ? 'offline' : 'failed' }));
    }
  }, [enabled, communityId, me]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  // Without a community (none to share with) there is nothing to wait for.
  const status: ReadStatus = !enabled ? 'ready' : communityId ? state.status : !ready ? 'loading' : offline ? 'offline' : 'ready';
  return { shares: communityId ? state.shares : NONE.shares, copies: state.copies, status, reload: load };
}
