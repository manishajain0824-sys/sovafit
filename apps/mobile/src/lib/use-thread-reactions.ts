// The reactions held for an open chat thread, group or private: live changes and reads kept in step (display only).
import { useCallback, useRef, useState } from 'react';
import type { MessageReactionRow, ReactionKey } from '@caltracker/shared';
import { applyReactionRow, ownReactionRow, replaceReactions, undoOwnReaction, withoutReactionsOf, type GroupReactionRow, type ReactionsByMessage } from './group-logic';

/** `load` reads the reactions of some messages (null when the read failed); it must be the same function on every render. */
export function useThreadReactions(load: (messageIds: readonly string[]) => Promise<GroupReactionRow[] | null>) {
  const [reactions, setReactions] = useState<ReactionsByMessage>({});
  // What is held right now, readable at once (my own tap needs the row it replaces before the next render).
  const held = useRef<ReactionsByMessage>({});
  const put = useCallback((next: (prev: ReactionsByMessage) => ReactionsByMessage) => {
    held.current = next(held.current);
    setReactions(held.current);
  }, []);
  // My own taps the server has not answered yet, and the order they are sent in.
  const flying = useRef<GroupReactionRow[]>([]);
  const sending = useRef<Promise<unknown>>(Promise.resolve());
  // My row as the server last had it, for each message with a tap of mine on its way (null = no reaction). A tap that
  // fails goes back to this, never to an earlier tap that was not stored either.
  const stored = useRef(new Map<string, MessageReactionRow | null>());
  // The live changes, numbered, so a read applies only what arrived while it was on its way.
  const reacted = useRef<{ n: number; row: GroupReactionRow }[]>([]);
  const reactedCount = useRef(0);

  /** One live change. */
  const react = useCallback((row: GroupReactionRow) => {
    // Numbered, so a read applies only what arrived while it was on its way; the newest 200 are kept.
    reacted.current = [...reacted.current.slice(-199), { n: ++reactedCount.current, row }];
    put((prev) => applyReactionRow(prev, row));
  }, [put]);

  /** Someone I just blocked: their reactions go at once, whether or not the read that follows works. */
  const dropReactionsOf = useCallback((userId: string) => {
    reacted.current = reacted.current.filter((x) => x.row.user_id !== userId);
    put((prev) => withoutReactionsOf(prev, userId));
  }, [put]);

  /**
   * Reads the reactions of the messages just read. A failed read keeps the pills as they are, and so does one that is
   * no longer wanted when it ends (the thread was read again meanwhile). Only the live changes that arrived during
   * this read are put back on top: an earlier one must not bring back what the server no longer returns (the reaction
   * of someone I have blocked since).
   */
  const readReactions = useCallback(
    async (ids: readonly string[], stillWanted: () => boolean) => {
      if (ids.length === 0) return;
      const since = reactedCount.current;
      const rows = await load(ids).catch(() => null);
      if (!rows || !stillWanted()) return;
      // A tap of mine still on its way stays shown: the read may have been answered before the server stored it.
      const during = [...reacted.current.filter((x) => x.n > since).map((x) => x.row), ...flying.current];
      put((prev) => replaceReactions(prev, ids, rows, during));
    },
    [load, put],
  );

  /**
   * My own tap (`reaction` null takes mine off): shown at once, then sent. Taps go to the server one after the other,
   * in the order made. When the send fails my row goes back to what the server last had (the row from before my taps,
   * or an earlier tap that was stored) and the failure is thrown on (rule J: nothing is kept to send later).
   */
  const reactMine = useCallback(
    (messageId: string, userId: string, reaction: ReactionKey | null, send: () => Promise<void>): Promise<void> => {
      const key = `${messageId}\n${userId}`;
      if (!stored.current.has(key)) stored.current.set(key, held.current[messageId]?.find((r) => r.userId === userId) ?? null);
      const row = ownReactionRow(held.current, messageId, userId, reaction);
      flying.current = [...flying.current, row];
      put((prev) => applyReactionRow(prev, row));
      const landed = () => {
        flying.current = flying.current.filter((x) => x !== row);
        // No tap of mine left on its way for this message: what is held is the server's again.
        if (!flying.current.some((x) => x.message_id === messageId && x.user_id === userId)) stored.current.delete(key);
      };
      const sent = sending.current.then(send);
      sending.current = sent.catch(() => undefined);
      return sent.then(
        () => {
          stored.current.set(key, reaction === null ? null : { userId, reaction, updatedAt: row.updated_at, name: '' });
          landed();
        },
        (e: unknown) => {
          const back = stored.current.get(key) ?? null;
          landed();
          put((prev) => undoOwnReaction(prev, row, back));
          throw e;
        },
      );
    },
    [put],
  );

  return { reactions, react, reactMine, dropReactionsOf, readReactions };
}
