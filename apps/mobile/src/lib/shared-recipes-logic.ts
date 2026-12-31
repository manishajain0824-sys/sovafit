// The Shared tab and another member's recipe (approved drawing v3 0-shared, with share-recipe drawing v2 10-16 and
// 27-31). Pure, so it is unit tested.
import { RECIPE_CATEGORY_GROUPS, SHARED_RECIPES_TAB, communityRecipeTag, filterRecipes, type FeedFilter, type RecipeCategory, type RecipeFilters } from '@caltracker/shared';
import { RECIPE_TABS, type RecipeTab } from './recipes-logic';
import type { SavedCopies, SharedRecipe } from './shared-recipes-api';

/** The Recipes tabs; once recipes can be shared, "From coach" is the Shared list. */
export const recipeTabs = (sharing: boolean): readonly { key: RecipeTab; label: string }[] =>
  sharing ? RECIPE_TABS.map((t) => (t.key === 'coach' ? { ...t, label: SHARED_RECIPES_TAB } : t)) : RECIPE_TABS;

/** The community feed's filters. "Recipes" takes the place of "Wins" (wins still show under All). */
export const feedFilterChips = (sharing: boolean, coachLabel: string): { key: FeedFilter; label: string }[] => [
  { key: 'all', label: 'All' },
  { key: 'coach', label: coachLabel },
  sharing ? { key: 'recipes', label: 'Recipes' } : { key: 'wins', label: 'Wins' },
];

export function feedFilterEmpty(filter: FeedFilter): string {
  if (filter === 'recipes') return 'No recipes shared yet. To share one, open it in Recipes and tap Share to community.';
  return filter === 'wins' ? 'No wins shared yet. Share a workout or a sticker!' : 'Nothing here yet.';
}

/** The category whose line icon stands in for a missing photo on the small card (drawing v3). */
export function recipeThumbCategory(categories: readonly RecipeCategory[]): RecipeCategory | null {
  for (const key of ['protein', 'dish', 'meal', 'diet'] as const) {
    const group = RECIPE_CATEGORY_GROUPS.find((g) => g.key === key);
    const found = categories.find((c) => group?.categories.includes(c));
    if (found) return found;
  }
  return null;
}

export type MemberEntry = { share: SharedRecipe; tag: ReturnType<typeof communityRecipeTag>; saved: boolean };

/** Members' recipes under the coach's, in the order given (newest share first), without what I reported or blocked. */
export function memberRecipes(
  shares: readonly SharedRecipe[],
  { me, query, filters, copies, hidden }: { me: string; query: string; filters: RecipeFilters; copies: SavedCopies; hidden: ReadonlySet<string> },
): MemberEntry[] {
  const q = query.trim().toLowerCase();
  return filterRecipes(shares, filters)
    .filter((s) => !hidden.has(s.id) && !hidden.has(s.postId) && !hidden.has(s.authorId) && (!q || s.name.toLowerCase().includes(q)))
    .map((share) => ({ share, tag: communityRecipeTag({ authorId: share.authorId, me, name: share.authorName }), saved: copies[share.id] !== undefined }));
}

export type ReadStatus = 'loading' | 'ready' | 'offline' | 'failed';

export function sharedListState({ coach, members, count, searching }: { coach: ReadStatus; members: ReadStatus; count: number; searching: boolean }): {
  loading: boolean;
  banner: 'offline' | 'failed' | null;
  box: 'empty' | 'offline' | null;
  noMatch: boolean;
} {
  const is = (s: ReadStatus) => coach === s || members === s;
  const loading = is('loading') && count === 0;
  const banner = loading ? null : is('offline') ? 'offline' : is('failed') ? 'failed' : null;
  const none = !loading && count === 0;
  const box = !none ? null : banner === 'offline' ? 'offline' : banner === null && !searching ? 'empty' : null;
  return { loading, banner, box, noMatch: none && banner === null && searching };
}

export const SHARED_EMPTY = {
  title: 'No shared recipes yet',
  body: 'Recipes from your coach and your coach’s other clients show here. To share yours, open it in Mine and tap Share to community.',
  button: 'Go to Mine',
} as const;

export const SHARED_OFFLINE = { title: 'Shared recipes need a connection', body: 'Shared recipes show when you are back online.', button: 'Retry' } as const;

export const SHARED_GONE = { title: 'This recipe is no longer shared', body: 'Copies you saved are still in Mine.', button: 'Back to Recipes' } as const;

export const SAVED_TOAST = 'Saved to your recipes';

export const REPORTED_RECIPE = 'Your coach will take a look. We’ve hidden the recipe for you.';

export type SaveFooter = { kind: 'save' | 'saved'; title: string; note: string | null; error: string | null; disabled: boolean };

/** Under another member's recipe: save a copy, or open the one already saved. */
export function saveFooter({ saved, saving, offline, error }: { saved: boolean; saving: boolean; offline: boolean; error: string | null }): SaveFooter {
  if (saved) return { kind: 'saved', title: 'Saved to Mine', note: null, error: null, disabled: false };
  if (offline) return { kind: 'save', title: 'Save to my recipes', note: 'No signal. Saving needs a connection.', error: null, disabled: true };
  if (error) return { kind: 'save', title: 'Try again', note: null, error, disabled: saving };
  return { kind: 'save', title: 'Save to my recipes', note: 'Saves your own copy to Mine. You can change it.', error: null, disabled: saving };
}
