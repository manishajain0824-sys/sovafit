// The reactions shown in the client's private chat with their coach (display only). They are only drawn in the open
// chat, so they are read and heard only while it is on screen: an open thread adds one listener (plan chat-actions §6).
import { useCallback, useEffect, useRef } from 'react';
import { heldMessageIds } from './coach-chat-logic';
import type { GroupReactionRow } from './group-logic';
import { loadMessageReactions } from './messages-api';
import { subscribeChanges } from './realtime';
import { useThreadReactions } from './use-thread-reactions';

export function useCoachReactions(conversationId: string | null, viewing: boolean, messages: readonly { id: string }[]) {
  const { reactions, react, reactMine, readReactions } = useThreadReactions(loadMessageReactions);
  const held = useRef(messages);
  const onScreen = useRef(viewing);
  useEffect(() => {
    held.current = messages;
    onScreen.current = viewing;
  });
  // Reads are numbered, and `applied` is the newest one shown.
  const run = useRef(0);
  const applied = useRef(0);

  /**
   * Reads the reactions of every message held, plus the ones a read has just returned (they are not in `messages`
   * yet). Nothing while the chat is not on screen. Each read asks for everything, so one that ends after a newer one
   * was shown has nothing to add and is dropped; one that ends after a newer one failed is still shown.
   */
  const syncReactions = useCallback(
    (justRead: readonly string[] = [], now = onScreen.current) => {
      if (!now) return;
      const mine = ++run.current;
      // Asked only once the read has worked (a failed read never gets here).
      void readReactions(heldMessageIds(held.current, justRead), () => {
        if (mine < applied.current) return false;
        applied.current = mine;
        return true;
      });
    },
    [readReactions],
  );

  // The open chat: what is shown now, then every change live (INSERT and UPDATE: taking one off is an UPDATE to null).
  // Joined, or rejoined after a drop: read again, for what was missed.
  useEffect(() => {
    if (!conversationId || !viewing) return;
    syncReactions([], true);
    return subscribeChanges(
      `thread-reactions-${conversationId}`,
      [{ table: 'message_reactions', filter: `conversation_id=eq.${conversationId}`, events: ['INSERT', 'UPDATE'] }],
      {
        onChange: (_table, row) => {
          if (typeof row.message_id === 'string' && typeof row.user_id === 'string') react(row as unknown as GroupReactionRow);
        },
        onReady: () => syncReactions([], true),
      },
    );
  }, [conversationId, viewing, react, syncReactions]);

  return { reactions, reactMine, syncReactions };
}
