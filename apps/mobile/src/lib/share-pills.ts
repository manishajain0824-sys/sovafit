import { shareCanPost, type ShareTicks } from '@caltracker/shared';

export type PillState = { shown: boolean; on: boolean; disabled: boolean };

/**
 * How the two pills of the Share sheet look. A sticker that was not earned still shows, greyed and unticked (it cannot
 * be ticked); a summary that is not available is not listed.
 */
export function sharePills(available: { sticker: boolean; summary: boolean }, ticks: Pick<ShareTicks, 'sticker' | 'summary'>): { sticker: PillState; summary: PillState } {
  return {
    sticker: { shown: true, on: available.sticker && ticks.sticker, disabled: !available.sticker },
    summary: { shown: available.summary, on: available.summary && ticks.summary, disabled: false },
  };
}

/**
 * What the sheet allows. `canPost`: a card post needs something ticked (anything else, or before the first preview, is
 * allowed). The Post button is hard-disabled (the muted grey look, Light and Dark) while preparing or when nothing can
 * be posted; the "Your workout card" placeholder box only shows when a post is possible (with nothing ticked the
 * "Nothing ticked" note speaks instead).
 */
export function shareSheetState(p: { workoutCard: boolean; available: { sticker: boolean; summary: boolean } | null; ticks: Pick<ShareTicks, 'sticker' | 'summary'>; preparing: boolean; hasCard: boolean; hasPreview: boolean }) {
  const canPost = !p.workoutCard || !p.available || shareCanPost(p.available, p.ticks);
  return {
    canPost,
    postDisabled: p.preparing || !canPost,
    showNothingTicked: !canPost,
    showCardPlaceholder: p.hasCard && !p.hasPreview && canPost,
  };
}
