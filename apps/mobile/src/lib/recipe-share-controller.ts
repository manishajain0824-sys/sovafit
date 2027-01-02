// What happens on my recipe page when I share, update or stop (use-recipe-share.ts shows it). No React, so it is tested.
import { communityRecipeProblem } from '@caltracker/shared';
import { RecipeShareError, type RecipeShare } from './community-recipes-api';
import { UPDATED_TOAST, failureFor, type ShareFailure } from './recipe-share-logic';

export type ShareApi = {
  load: () => Promise<RecipeShare>;
  share: (postId: string, body: string) => Promise<void>;
  update: (shareId: string) => Promise<void>;
  stop: (shareId: string) => Promise<void>;
};

export type ShareView = {
  /** Null until the first read works: nothing is shown rather than a guess. */
  info: RecipeShare | null;
  offline: boolean;
  busy: 'share' | 'update' | 'stop' | null;
  failure: ShareFailure | null;
  sheetOpen: boolean;
  sheetError: string | null;
  toast: string | null;
};

export const NO_SHARE_VIEW: ShareView = { info: null, offline: false, busy: null, failure: null, sheetOpen: false, sheetError: null, toast: null };

const codeOf = (e: unknown) => (e instanceof RecipeShareError ? e.code : '');
const noSignal = (e: unknown) => e instanceof RecipeShareError && e.noSignal;

export function createRecipeShareController(api: ShareApi, newId: () => string) {
  let view = NO_SHARE_VIEW;
  let listener: ((v: ShareView) => void) | null = null;
  // Kept until the share goes through, so a retry after a lost answer is the same share and post.
  let postId: string | null = null;
  let reads = 0;
  const set = (change: Partial<ShareView>) => {
    view = { ...view, ...change };
    listener?.(view);
  };

  async function load(): Promise<void> {
    const mine = ++reads;
    try {
      const info = await api.load();
      if (mine === reads) set({ info, offline: false });
    } catch (e) {
      if (mine === reads && noSignal(e)) set({ offline: true });
    }
  }

  async function act(action: 'update' | 'stop'): Promise<void> {
    const id = view.info?.shares.find((s) => s.stopReason === null)?.id;
    if (!id || view.busy) return;
    set({ busy: action, failure: null, toast: null });
    try {
      await api[action](id);
      if (action === 'update') set({ toast: UPDATED_TOAST });
      await load();
    } catch (e) {
      // Not shared any more (stopped elsewhere, or the coach removed it): the next read says what is true.
      if (communityRecipeProblem(action, codeOf(e)).refresh) await load();
      else set({ failure: failureFor(action, codeOf(e)), offline: noSignal(e) || view.offline });
    } finally {
      set({ busy: null });
    }
  }

  return {
    get: () => view,
    subscribe(to: (v: ShareView) => void) {
      listener = to;
      to(view);
      return () => {
        listener = null;
      };
    },
    load,
    openSheet: () => set({ sheetOpen: true, sheetError: null }),
    closeSheet: () => set({ sheetOpen: false, sheetError: null }),
    hideToast: () => set({ toast: null }),
    async share(body: string): Promise<void> {
      if (view.busy) return;
      set({ busy: 'share', sheetError: null });
      postId ??= newId();
      try {
        await api.share(postId, body);
        postId = null;
        set({ sheetOpen: false, failure: null });
        await load();
      } catch (e) {
        const problem = communityRecipeProblem('share', codeOf(e));
        if (problem.newId) postId = null;
        if (problem.refresh) {
          set({ sheetOpen: false });
          await load();
        } else set({ sheetError: problem.message });
      } finally {
        set({ busy: null });
      }
    },
    update: () => act('update'),
    stop: () => act('stop'),
  };
}

export type RecipeShareController = ReturnType<typeof createRecipeShareController>;
