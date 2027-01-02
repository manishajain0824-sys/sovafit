import { useEffect, useMemo, useState } from 'react';
import { quoteToShow, staleQuotes, type QuoteChange, type QuotedMessage, type ReplyQuote } from '@caltracker/shared';
import { loadReplyQuotes, type QuoteKind } from './reply-api';
import { replyIds } from './reply-logic';

type Loaded = QuotedMessage & { replyToId?: string | undefined };
const NONE: readonly QuoteChange[] = [];

/**
 * The quotes of the replies on screen. Read again whenever the messages change (a refresh can turn a quote into
 * "unavailable"). `quoteOf` also answers for a reply still on its way, from the message it quotes.
 */
export function useReplyQuotes(kind: QuoteKind, messages: readonly Loaded[], rereadOn = 0, changes: readonly QuoteChange[] = NONE) {
  const [server, setServer] = useState<Record<string, ReplyQuote>>({});
  // A change heard for a message not on screen (the list only grows): before the check below, which drops entries.
  const [applied, setApplied] = useState(0);
  if (changes.length > applied) {
    setApplied(changes.length);
    setServer((before) => staleQuotes(before, changes.slice(applied)));
  }
  // An original that left the list may be one I can't see any more: forget its words until the server says again.
  const [seen, setSeen] = useState(messages);
  if (seen !== messages) {
    setSeen(messages);
    const now = new Set(messages.map((m) => m.id));
    const gone = new Set(seen.filter((m) => !now.has(m.id)).map((m) => m.id));
    if (gone.size > 0) setServer((before) => Object.fromEntries(Object.entries(before).filter(([, q]) => q.state !== 'shown' || !gone.has(q.replyToId))));
  }
  useEffect(() => {
    let current = true;
    const ids = replyIds(messages);
    if (ids.length === 0) return;
    void loadReplyQuotes(kind, ids)
      .then((read) => current && read && setServer((before) => ({ ...before, ...read })))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [kind, messages, rereadOn, changes]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  return useMemo(() => {
    const quoteOf = (item: object): ReplyQuote | null => {
      const { id, replyToId, removed } = item as { id?: string; replyToId?: string; removed?: boolean };
      if (replyToId === undefined || removed) return null;
      return quoteToShow(id === undefined ? undefined : server[id], byId.get(replyToId));
    };
    /** The thumbnails to sign. */
    const paths = messages.flatMap((m) => quoteOf(m)?.thumbPath ?? []);
    return { quoteOf, paths };
  }, [server, byId, messages]);
}
