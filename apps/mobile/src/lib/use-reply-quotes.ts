import { useEffect, useMemo, useState } from 'react';
import { quoteToShow, type QuotedMessage, type ReplyQuote } from '@caltracker/shared';
import { loadReplyQuotes, type QuoteKind } from './reply-api';
import { replyIds } from './reply-logic';

type Loaded = QuotedMessage & { replyToId?: string | undefined };

/**
 * The quotes of the replies on screen. Read again whenever the messages change (a refresh can turn a quote into
 * "unavailable"). `quoteOf` also answers for a reply still on its way, from the message it quotes.
 */
export function useReplyQuotes(kind: QuoteKind, messages: readonly Loaded[]) {
  const [server, setServer] = useState<Record<string, ReplyQuote>>({});
  useEffect(() => {
    const ids = replyIds(messages);
    if (ids.length === 0) return;
    void loadReplyQuotes(kind, ids)
      .then((read) => read && setServer((before) => ({ ...before, ...read })))
      .catch(() => undefined);
  }, [kind, messages]);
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
