// Reply to a message on the phone: the parts without React or the network.
import { isBadReply, quoteLine, quoteWho, type ReplyQuote } from '@caltracker/shared';

export type ReplyRow = { body: string; reply_to_id?: string | undefined };

/** A quoted message the database refuses (gone, or not mine to see) must never keep the words from being sent. */
export async function insertWithReply<R extends { reply_to_id?: string | undefined }, T extends { error: { code?: string; hint?: string | null } | null }>(row: R, insert: (row: R) => PromiseLike<T>): Promise<T> {
  const first = await insert(row);
  if (row.reply_to_id === undefined || !isBadReply(first.error)) return first;
  const plain = { ...row };
  delete plain.reply_to_id;
  return insert(plain);
}

export const replyIds = (messages: readonly { id: string; replyToId?: string | undefined; removed?: boolean | undefined }[]): string[] =>
  messages.filter((m) => m.replyToId !== undefined && !m.removed).map((m) => m.id);

/** What a quote (in a bubble, or in the strip over the write box) draws. */
export type QuoteView = { replyToId: string; who: string | null; words: string; camera: boolean; italic: boolean; thumbUrl: string | undefined };

export function quoteView(q: ReplyQuote, me: string, nameOf: (userId: string) => string, urls: Record<string, string>): QuoteView {
  return { replyToId: q.replyToId, who: quoteWho(q, me, nameOf), ...quoteLine(q), thumbUrl: q.thumbPath ? urls[q.thumbPath] : undefined };
}

/** How far a swiped bubble slides, and how far it must go to reply. */
const SWIPE_MAX = 72;
export const SWIPE_REPLY_AT = 56;

/** Sideways and to the right: anything else stays with the list's scrolling and the bubble's press and hold. */
export const swipeClaims = (dx: number, dy: number): boolean => dx > 10 && dx > Math.abs(dy) * 2;
export const swipeOffset = (dx: number): number => Math.min(Math.max(dx, 0), SWIPE_MAX);
export const swipeReplies = (dx: number): boolean => dx >= SWIPE_REPLY_AT;

/** Pages of earlier messages a jump may read before it gives up. */
const JUMP_LOADS_MAX = 10;

export type JumpRow = { kind: string; item?: object };

export function jumpStep(rows: readonly JumpRow[], messageId: string, more: { hasMore: boolean; loads: number }): { kind: 'scroll'; index: number } | { kind: 'load' } | { kind: 'stop' } {
  const index = rows.findIndex((r) => r.kind === 'message' && r.item !== undefined && 'id' in r.item && r.item.id === messageId);
  if (index >= 0) return { kind: 'scroll', index };
  return more.hasMore && more.loads < JUMP_LOADS_MAX ? { kind: 'load' } : { kind: 'stop' };
}
