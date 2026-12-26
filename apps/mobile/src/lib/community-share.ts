// What a client can share to the community from the zoo book and a workout summary. The phone only says which
// sticker or which workout; the database builds the card from its own records (the zoo book, the workout log and its
// stored award), so no number on a card comes from the phone. Never the sets, body measurements or InBody numbers.
import type { AwardResult, CardRequest, CardText, CommunityCard, WorkoutLogDoc } from '@caltracker/shared';
import type { AlbumItem } from './album-logic';

/** A sticker the client owns (locked ones can't be shared). */
export function stickerShareCard(item: AlbumItem): CardRequest | null {
  return item.owned ? { kind: 'sticker', stickerKey: item.key } : null;
}

/**
 * A finished workout, once the server has its award (which also means the log has synced): the database builds the
 * card from the log and that award, so before then there is nothing to share yet.
 */
export function workoutShareCard(log: Pick<WorkoutLogDoc, 'id' | 'status'>, award: AwardResult | null): CardRequest | null {
  return log.status === 'completed' && award ? { kind: 'workout', logId: log.id } : null;
}

/** Shown on a finished workout whose award isn't on the server yet. */
export const SHARE_NOT_READY = 'Sharing is ready once your workout finishes syncing.';

/**
 * A tap on the summary's Share: `open` it; or `wait` while the award is still on its way for a workout finished on
 * this phone (the button shows busy and Share opens by itself once it is there); or say it is `not_ready` when no
 * award is coming (an older workout without one, a removed client).
 */
export function shareTapStep(ready: boolean, awardComing: boolean): 'open' | 'wait' | 'not_ready' {
  if (ready) return 'open';
  return awardComing ? 'wait' : 'not_ready';
}

/**
 * Whether a Share tap is still waiting for the award after `event`: only the tap itself starts the wait (`wait`).
 * It ends when Share has opened or was refused, and is given up when the client moves on: another screen opens
 * over the summary (`blur`: a tapped message, a link) or "Add missed sets" (`reopen`). Share must never open by
 * itself over something else.
 */
export function shareStillWaiting(event: 'wait' | 'opened' | 'refused' | 'blur' | 'reopen'): boolean {
  return event === 'wait';
}

/**
 * What a waiting Share does now: open the workout `card`, offer the `menu` (workout or PRs), `refuse` (no award
 * will come), or nothing yet (`none`: not waiting, or the award is still on its way).
 */
export function waitingShareStep(o: { waiting: boolean; hasCard: boolean; hasPrCard: boolean; awardGone: boolean }): 'none' | 'card' | 'menu' | 'refuse' {
  if (!o.waiting) return 'none';
  if (o.hasCard) return o.hasPrCard ? 'menu' : 'card';
  return o.awardGone ? 'refuse' : 'none';
}

/** The personal bests a finished workout set, when the stored award has any. */
export function prShareCard(log: WorkoutLogDoc, award: AwardResult | null): CardRequest | null {
  if (log.status !== 'completed' || !award || award.prs.length === 0) return null;
  return { kind: 'pr', logId: log.id };
}

/** A friendly message for create_community_post's refusals (never the raw database error). */
export function postErrorMessage(code: string | undefined, withCard: boolean): string {
  if (withCard && code === '42501') return 'You can only share your own stickers and finished workouts.';
  if (withCard && code === '22023') return 'That can’t be shared yet. Try again once your workout has synced.';
  if (code === '42501') return 'You can’t post in the community right now.';
  if (code === '23514' || code === '22023') return 'That post couldn’t be saved. Check the text and photos and try again.';
  return 'Couldn’t post. Please try again.';
}

/** The route that opens the composer with a card attached. */
export const shareHref = (card: CardRequest) => ({ pathname: '/community/new' as const, params: { card: JSON.stringify(card) } });

/**
 * The small lines under a card's headline. A workout card with its weight sentence shows only the sticker and that
 * headline (owner, 2026-11-21: "Pat lifted 8,738 lb — about as much as 2.6 hippos 🦛"): no workout name, no
 * "N exercises · N sets". Older workout cards without the weight keep their lines (the name is their headline).
 */
export function cardLinesShown(card: Pick<CommunityCard, 'kind'>, text: Pick<CardText, 'badge' | 'lines'>): string[] {
  return card.kind === 'workout' && text.badge === null ? [] : text.lines;
}
