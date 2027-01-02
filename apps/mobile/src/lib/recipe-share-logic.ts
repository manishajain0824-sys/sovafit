// Sharing my recipe to the coach's group: the words and what the share row shows (approved drawings, share-recipe
// drawing-v2 1-5, 17-20, 26, 32-38, with drawing-v3's "Recipes › Shared" for the old Community tab).
import { communityRecipeProblem, type RecipeShareState } from '@caltracker/shared';

export type ShareFailure = { action: 'update' | 'stop'; message: string };

export type ShareRow = {
  kind: 'share' | 'shared' | 'changed' | 'removed';
  title: string;
  sub: string;
  /** Why it is greyed: no signal. */
  why: string | null;
  error: string | null;
  updateLabel: string | null;
  stopLabel: string | null;
};

const TRY_AGAIN = 'Try again';

/** Null: no row (a copy saved from someone can't be shared again). */
export function shareRow({ state, offline, failure }: { state: RecipeShareState; offline: boolean; failure: ShareFailure | null }): ShareRow | null {
  const row = (kind: ShareRow['kind'], title: string, sub: string, more: Partial<ShareRow> = {}): ShareRow => ({ kind, title, sub, why: null, error: null, updateLabel: null, stopLabel: null, ...more });
  switch (state) {
    case 'saved_copy':
      return null;
    case 'not_shared':
    case 'removed_can_share':
      return row('share', SHARE_TITLE, 'Your coach’s group can see it', { why: offline ? 'No signal. Sharing needs a connection.' : null });
    case 'shared': {
      // Offline is not drawn for a shared recipe: a stop that fails says so.
      const error = failure?.action === 'stop' ? failure.message : null;
      return row('shared', 'Shared', 'In Recipes › Shared', { error, stopLabel: error ? TRY_AGAIN : 'Stop sharing' });
    }
    case 'changed': {
      const shown = offline ? null : failure;
      return row('changed', 'Your group sees the earlier version', 'Your changes show after you update.', {
        why: offline ? 'No signal. Updating and stopping need a connection.' : null,
        error: shown?.message ?? null,
        updateLabel: shown?.action === 'update' ? TRY_AGAIN : 'Update shared recipe',
        stopLabel: shown?.action === 'stop' ? TRY_AGAIN : 'Stop sharing',
      });
    }
    case 'removed':
      return row('removed', 'Your coach removed this from Shared', 'It is still in Mine. You can share it again after you change it.');
  }
}

export const SHARE_TITLE = 'Share to community';

/** The sheet shown before sharing (drawing 2). */
export const SHARE_SHEET = {
  whoLabel: 'Who sees it',
  who: 'Only your coach’s group sees this',
  whoMore: 'Your coach and your coach’s other clients.',
  whatLabel: 'What they see',
  what: ['Your name and profile photo', 'Recipe name, description, categories, time', 'Recipe photo', 'Ingredients, including foods you made', 'Steps', 'Calories, protein, carbs, fat'],
  photoLine: 'Recipe photo',
  noPhoto: 'none on this one',
  keep: 'They see it as it is now. Later changes show only after you tap Update.\nMembers can save their own copy. It stays theirs if you stop sharing.',
  notShared: 'Not shared: your food log, weight, targets, meal plan, recipe notes and other recipes.',
  wordsLabel: 'Words for the post (optional)',
  wordsHint: 'Say something about it',
  share: 'Share',
  retry: TRY_AGAIN,
} as const;

export const STOP_SHARING = {
  title: 'Stop sharing this recipe?',
  body: 'It leaves Recipes › Shared and its post is removed. Your recipe stays in Mine. Copies others saved stay with them.',
  confirm: 'Stop sharing',
} as const;

/** The editor's "Remove this recipe?" words (drawing 18). */
export function removeRecipeBody(shared: boolean): string {
  const kept = 'Meals you already logged keep their numbers.';
  return shared ? `${kept} It also stops being shared. Copies others saved stay with them.` : kept;
}

/** Deleting a recipe's post (drawings 19, 20): the recipe itself stays shared. */
export const POST_KEEPS_RECIPE = 'The recipe stays in Recipes › Shared';

export const UPDATED_TOAST = 'Your group now sees this version';

export const failureFor = (action: 'update' | 'stop', code: string): ShareFailure => ({
  action,
  message: communityRecipeProblem(action, code).message ?? '',
});
