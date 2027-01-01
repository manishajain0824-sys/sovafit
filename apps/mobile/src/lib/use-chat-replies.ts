// What both chats need for replies: the quotes on screen, the message being answered, and going to a quoted one.
import { useCallback, useMemo, useState, type RefObject } from 'react';
import type { FlatList } from 'react-native';
import { quoteOfMessage, thumbPathOf, type QuoteChange, type QuotedMessage } from '@caltracker/shared';
import { quoteView, type JumpRow, type QuoteView } from './reply-logic';
import type { QuoteKind } from './reply-api';
import { useJumpToMessage } from './use-jump-to-message';
import { useReplyQuotes } from './use-reply-quotes';

export function useChatReplies<T extends JumpRow>({ kind, messages, rows, listRef, hasMore, loadEarlier, rereadOn = 0, changes }: {
  kind: QuoteKind;
  messages: readonly (QuotedMessage & { replyToId?: string | undefined })[];
  rows: readonly T[];
  listRef: RefObject<FlatList<T> | null>;
  hasMore: boolean;
  loadEarlier: () => Promise<unknown>;
  /** Goes up when a message that isn't on screen changed: a quote of it must be read again. */
  rereadOn?: number;
  /** What changed off screen: cached quotes of it are not shown until read again. */
  changes?: readonly QuoteChange[] | undefined;
}) {
  const quotes = useReplyQuotes(kind, messages, rereadOn, changes);
  const jumping = useJumpToMessage({ listRef, rows, hasMore, loadEarlier });
  const [chosen, setChosen] = useState<QuotedMessage | null>(null);
  const target = chosen ? (messages.find((m) => m.id === chosen.id && !m.removed) ?? null) : null;
  // Gone from the list (blocked sender, removed): nothing of it stays over the write box.
  if (chosen && !target) setChosen(null);
  const targetThumb = target && target.imagePaths[0] ? thumbPathOf(target.imagePaths[0]) : null;
  const paths = useMemo(() => (targetThumb ? [...quotes.paths, targetThumb] : quotes.paths), [quotes.paths, targetThumb]);
  const clear = useCallback(() => setChosen(null), []);

  return {
    ...jumping,
    /** Thumbnails to sign with the chat's other photos. */
    paths,
    reply: setChosen,
    clear,
    /** The id to send with the next message. */
    replyToId: target?.id,
    /** The strip over the write box, or null. */
    strip(me: string, nameOf: (userId: string) => string, urls: Record<string, string>): { quote: QuoteView; onCancel: () => void } | null {
      return target ? { quote: quoteView(quoteOfMessage(target), me, nameOf, urls), onCancel: clear } : null;
    },
    /** A bubble's quote and where a tap on it goes. */
    bubble(item: object, me: string, nameOf: (userId: string) => string, urls: Record<string, string>): { quote: QuoteView | null; onOpenQuote: (() => void) | undefined } {
      const q = quotes.quoteOf(item);
      if (!q) return { quote: null, onOpenQuote: undefined };
      return { quote: quoteView(q, me, nameOf, urls), onOpenQuote: q.state === 'hidden' ? undefined : () => jumping.jump(q.replyToId) };
    },
  };
}
