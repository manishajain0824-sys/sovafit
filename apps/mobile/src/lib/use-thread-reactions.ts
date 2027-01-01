// The reactions held for an open chat thread, group or private: live changes and reads kept in step (display only).
import { useCallback, useRef, useState } from 'react';
import type { MessageReactionRow, ReactionKey } from '@caltracker/shared';
import { applyReactionRow, ownReactionRow, replaceReactions, toReaction, undoOwnReaction, withoutReactionsOf, type GroupReactionRow, type ReactionsByMessage } from './group-logic';

const keyOf = (messageId: string, userId: string) => `${messageId}\n${userId}`;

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
  // fails goes back to this, never to an earlier tap that was not stored either. It follows what the server says
  // meanwhile: a live change to my row (my other phone) and a read. A stored tap sets it too, unless its own echo has
  // already come in (what arrived after the echo is newer than the tap).
  const stored = useRef(new Map<string, MessageReactionRow | null>());
  // My taps the server has stored, counted, and for each message the count at the last one and the row it stored: a
  // read that began before a tap was stored may not have it, so it must not take that row back. No row when the echo
  // had already come in (what is held, and any read after it, is the server's).
  const storedCount = useRef(0);
  const storedAt = useRef(new Map<string, { n: number; row: GroupReactionRow | null }>());
  // The live changes, numbered, so a read applies only what arrived while it was on its way.
  const reacted = useRef<{ n: number; row: GroupReactionRow }[]>([]);
  const reactedCount = useRef(0);

  /** One live change. */
  const react = useCallback((row: GroupReactionRow) => {
    // Numbered, so a read applies only what arrived while it was on its way; the newest 200 are kept.
    reacted.current = [...reacted.current.slice(-199), { n: ++reactedCount.current, row }];
    // My own row changed on the server while a tap of mine is on its way: that is what a failed tap goes back to.
    const key = keyOf(row.message_id, row.user_id);
    if (stored.current.has(key)) stored.current.set(key, toReaction(row));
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
      const storedSince = storedCount.current;
      const rows = await load(ids).catch(() => null);
      if (!rows || !stillWanted()) return;
      const live = reacted.current.filter((x) => x.n > since).map((x) => x.row);
      // What the server has for me, for each message read with a tap of mine on its way: the read's row (none = no
      // reaction), then a live change that arrived during the read. Not when a tap of mine was stored since the read
      // began: the read may have been answered before that.
      for (const key of stored.current.keys()) {
        const [messageId = '', userId = ''] = key.split('\n');
        if (!ids.includes(messageId) || (storedAt.current.get(key)?.n ?? 0) > storedSince) continue;
        const mine = (r: GroupReactionRow) => r.message_id === messageId && r.user_id === userId;
        const row = live.filter(mine).at(-1) ?? rows.find(mine);
        stored.current.set(key, row ? toReaction(row) : null);
      }
      // My taps stored since the read began, in place of the read's older rows for me.
      const saved = [...storedAt.current.values()].flatMap((x) => (x.n > storedSince && x.row && ids.includes(x.row.message_id) ? [x.row] : []));
      const fresh = rows.filter((r) => !saved.some((s) => s.message_id === r.message_id && s.user_id === r.user_id));
      // A tap of mine still on its way stays shown: the read may have been answered before the server stored it.
      const during = [...saved, ...live, ...flying.current];
      put((prev) => replaceReactions(prev, ids, fresh, during));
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
      const key = keyOf(messageId, userId);
      if (!stored.current.has(key)) stored.current.set(key, held.current[messageId]?.find((r) => r.userId === userId) ?? null);
      const row = ownReactionRow(held.current, messageId, userId, reaction);
      flying.current = [...flying.current, row];
      put((prev) => applyReactionRow(prev, row));
      const landed = () => {
        flying.current = flying.current.filter((x) => x !== row);
        // No tap of mine left on its way for this message: what is held is the server's again.
        // (`storedAt` stays: a read that began before this tap was stored can still come back during my next tap.)
        if (!flying.current.some((x) => x.message_id === messageId && x.user_id === userId)) stored.current.delete(key);
      };
      // The live changes that had arrived when this tap went to the server (taps wait their turn): one for my row
      // that comes in after that, with the tap's own reaction, is its echo.
      let sentAt = Infinity;
      const sent = sending.current.then(() => {
        sentAt = reactedCount.current;
        return send();
      });
      sending.current = sent.catch(() => undefined);
      return sent.then(
        () => {
          // The echo can come in before this answer. From it on `stored` follows the server by itself, and my other
          // phone may have changed my row since: then it is left alone, never set back to this tap.
          const echoed = reacted.current.some(
            (x) => x.n > sentAt && x.row.message_id === messageId && x.row.user_id === userId && toReaction(x.row).reaction === reaction,
          );
          if (!echoed) stored.current.set(key, reaction === null ? null : { userId, reaction, updatedAt: row.updated_at, name: '' });
          storedAt.current.set(key, { n: ++storedCount.current, row: echoed ? null : row });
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
