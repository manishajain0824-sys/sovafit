import type { ShareTicks } from '@caltracker/shared';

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
