import type { CardRequest, CommunityCard } from './schema';

// What the Share sheet lets the author tick for a workout post: the sticker, the Workout Summary (and, with it, each
// exercise's best set). Only the request carries it; the database builds the card from what was asked for.

export type ShareTicks = { sticker: boolean; summary: boolean; exercises: boolean };

/** The request for a ticked selection. Always names both (an older app's bare request means sticker only: the summary is never shared unasked). */
export function shareRequestFor(base: CardRequest, t: ShareTicks): CardRequest {
  if (base.kind !== 'workout') return base;
  return {
    kind: 'workout',
    logId: base.logId,
    sticker: t.sticker,
    summary: t.summary,
    ...(t.summary && t.exercises ? { exercises: true } : {}),
  };
}

/** What the full card carries, so only that is listed: no sticker earned means no Sticker line. */
export function shareAvailable(full: CommunityCard): { sticker: boolean; summary: boolean } {
  if (full.kind !== 'workout') return { sticker: false, summary: false };
  // A summary with no total and no measured exercise would draw an empty box: not available.
  const sm = full.summary;
  return { sticker: Boolean(full.stickerKey), summary: Boolean(sm && (sm.total > 0 || sm.metric !== null)) };
}

/** Post needs at least one listed item ticked; with nothing listed (no tick list shown) the plain card posts as before. */
export function shareCanPost(available: { sticker: boolean; summary: boolean }, t: Pick<ShareTicks, 'sticker' | 'summary'>): boolean {
  if (!available.sticker && !available.summary) return true;
  return (available.sticker && t.sticker) || (available.summary && t.summary);
}

/** A workout card with the summary and no sticker draws as the summary alone (no card for the workout's name above it). */
export function summaryOnly(card: CommunityCard): boolean {
  return card.kind === 'workout' && !card.stickerKey && shareAvailable(card).summary;
}
