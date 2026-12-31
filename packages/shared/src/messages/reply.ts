// Reply to a message: what a quote shows. The server's answer comes from message_reply_quotes /
// group_message_reply_quotes; a message already on screen gives the same thing without waiting.
import { thumbPathOf } from './photos';

export type ReplyQuote = {
  replyToId: string;
  /** 'hidden': the reader may not see the original, so nothing of it is kept. */
  state: 'shown' | 'deleted' | 'hidden';
  senderId: string | null;
  snippet: string;
  hasPhoto: boolean;
  thumbPath: string | null;
};

export type ReplyQuoteRow = {
  message_id: string;
  reply_to_id: string;
  state: string;
  sender_id: string | null;
  snippet: string | null;
  has_photo: boolean;
  thumb_path: string | null;
};

const bare = (replyToId: string, state: 'deleted' | 'hidden', senderId: string | null): ReplyQuote => ({ replyToId, state, senderId, snippet: '', hasPhoto: false, thumbPath: null });

/** A change that makes cached quotes out of date: one message edited or deleted, or a sender I no longer see. */
export type QuoteChange = { id: string; deleted: boolean } | { senderId: string };

/** The cached quotes with nothing kept of what changed, until the server answers for them again. */
export function staleQuotes(cached: Record<string, ReplyQuote>, changes: readonly QuoteChange[]): Record<string, ReplyQuote> {
  return Object.fromEntries(
    Object.entries(cached).map(([key, quote]) => [
      key,
      changes.reduce((q, c) => {
        if ('senderId' in c) return q.senderId === c.senderId ? bare(q.replyToId, 'hidden', null) : q;
        if (q.replyToId !== c.id || q.state !== 'shown') return q;
        return c.deleted ? bare(q.replyToId, 'deleted', q.senderId) : bare(q.replyToId, 'hidden', null);
      }, quote),
    ]),
  );
}

export function quoteFromRow(r: ReplyQuoteRow): ReplyQuote {
  if (r.state === 'deleted') return bare(r.reply_to_id, 'deleted', r.sender_id);
  if (r.state !== 'shown') return bare(r.reply_to_id, 'hidden', null);
  return { replyToId: r.reply_to_id, state: 'shown', senderId: r.sender_id, snippet: r.snippet ?? '', hasPhoto: r.has_photo, thumbPath: r.thumb_path };
}

export type QuotedMessage = { id: string; senderId: string; body: string; imagePaths: string[]; removed?: boolean | undefined; expired?: boolean | undefined };

/** The same limit the server cuts its snippet at. */
const SNIPPET_MAX = 140;

export function quoteOfMessage(m: QuotedMessage): ReplyQuote {
  if (m.removed) return bare(m.id, 'deleted', m.senderId);
  const first = m.imagePaths[0];
  return {
    replyToId: m.id,
    state: 'shown',
    senderId: m.senderId,
    snippet: m.body.replace(/\s+/g, ' ').trim().slice(0, SNIPPET_MAX),
    hasPhoto: first !== undefined || m.expired === true,
    thumbPath: first === undefined ? null : thumbPathOf(first),
  };
}

/** The quote to draw: the loaded message has the current words; only the server knows that it must stay hidden. */
export function quoteToShow(server: ReplyQuote | undefined, loaded: QuotedMessage | undefined): ReplyQuote | null {
  if (server?.state === 'hidden') return server;
  return loaded ? quoteOfMessage(loaded) : (server ?? null);
}

export function quoteLine(q: ReplyQuote): { words: string; camera: boolean; italic: boolean } {
  if (q.state === 'deleted') return { words: 'Message deleted', camera: false, italic: true };
  if (q.state === 'hidden') return { words: 'Message unavailable', camera: false, italic: true };
  const words = q.hasPhoto ? (q.snippet ? `Photo · ${q.snippet}` : 'Photo') : q.snippet;
  return { words, camera: q.hasPhoto, italic: false };
}

/** The name over the quoted words; null when the reader may not know whose they were. */
export function quoteWho(q: ReplyQuote, me: string, nameOf: (userId: string) => string): string | null {
  if (q.senderId === null) return null;
  return q.senderId === me ? 'You' : nameOf(q.senderId);
}

/** The database refused the quoted message (gone, or not the sender's to see): the message goes without it. */
export function isBadReply(error: { code?: string | null | undefined; hint?: string | null | undefined } | null | undefined): boolean {
  return error?.code === '23514' && error.hint === 'bad_reply';
}
