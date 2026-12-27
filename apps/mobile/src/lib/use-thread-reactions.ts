// The reactions held for an open chat thread, group or private: live changes and reads kept in step (display only).
import { useCallback, useRef, useState } from 'react';
import { applyReactionRow, replaceReactions, withoutReactionsOf, type GroupReactionRow, type ReactionsByMessage } from './group-logic';

/** `load` reads the reactions of some messages (null when the read failed); it must be the same function on every render. */
export function useThreadReactions(load: (messageIds: readonly string[]) => Promise<GroupReactionRow[] | null>) {
  const [reactions, setReactions] = useState<ReactionsByMessage>({});
  // The live changes, numbered, so a read applies only what arrived while it was on its way.
  const reacted = useRef<{ n: number; row: GroupReactionRow }[]>([]);
  const reactedCount = useRef(0);

  /** One live change. */
  const react = useCallback((row: GroupReactionRow) => {
    // Numbered, so a read applies only what arrived while it was on its way; the newest 200 are kept.
    reacted.current = [...reacted.current.slice(-199), { n: ++reactedCount.current, row }];
    setReactions((prev) => applyReactionRow(prev, row));
  }, []);

  /** Someone I just blocked: their reactions go at once, whether or not the read that follows works. */
  const dropReactionsOf = useCallback((userId: string) => {
    reacted.current = reacted.current.filter((x) => x.row.user_id !== userId);
    setReactions((prev) => withoutReactionsOf(prev, userId));
  }, []);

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
      const during = reacted.current.filter((x) => x.n > since).map((x) => x.row);
      setReactions((prev) => replaceReactions(prev, ids, rows, during));
    },
    [load],
  );

  return { reactions, react, dropReactionsOf, readReactions };
}
