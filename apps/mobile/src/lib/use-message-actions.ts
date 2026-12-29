// What the press and hold menu does in an open chat, group or private (chat actions PR 9): which message is held,
// whose reactions are listed, which one is being edited or asked about, and what each failure leaves on screen
// (rules G to K of the brief). The screens only draw this.
import { useCallback, useEffect, useRef, useState } from 'react';
import { EDIT_WINDOW_MS, editGoneLine, nextReactionOnTap, type DeletedBy, type ErrorCode, type MessageReactionRow, type ReactionKey } from '@caltracker/shared';
import { ChatActionError } from './chat-actions';

/** A stored message as the menu needs it. `removed`: it shows as a deleted line now. */
export type ActionMessage = { id: string; senderId: string; body: string; imagePaths: readonly string[]; createdAt: string; removed?: boolean | undefined; deleted?: DeletedBy | null | undefined };

export type EditState = { id: string; original: string; note: string | undefined; endsAt: number; saving: boolean; failed: ErrorCode | null };

type Options = {
  me: string;
  /** The stored messages shown (not the ones still being sent). */
  messages: readonly ActionMessage[];
  reactions: Readonly<Record<string, readonly MessageReactionRow[]>>;
  /** Shows my reaction at once, sends it, and puts the old one back when the send fails. */
  react: (messageId: string, reaction: ReactionKey | null) => Promise<void>;
  edit: (messageId: string, body: string) => Promise<void>;
  remove: (messageId: string) => Promise<void>;
  /** Reads the chat again (the message or the group changed under the action). */
  reread: () => void;
  /** Says why an action was refused (not used for a lost connection: the chat's own banner shows then). */
  say: (message: string) => void;
};

const PHOTO_NOTE = 'The photo stays as it is.';

export function useMessageActions({ me, messages, reactions, react, edit, remove, reread, say }: Options) {
  const [heldId, setHeldId] = useState<string | null>(null);
  const [whoId, setWhoId] = useState<string | null>(null);
  const [askId, setAskId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [editing, setEditing] = useState<EditState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const latest = useRef({ messages, reactions, editingId: null as string | null });
  useEffect(() => {
    latest.current = { messages, reactions, editingId: editing?.id ?? null };
  });

  const shown = (id: string | null) => (id === null ? null : (messages.find((m) => m.id === id && m.removed !== true) ?? null));
  // Rule H: the menu, the list of who reacted and the question close when their message goes.
  const held = shown(heldId);
  const who = shown(whoId);
  const asking = deleting ? askId : (shown(askId)?.id ?? null);

  /** A failed action: the banner for a lost connection, else the reason; a changed chat is read again. */
  const failed = useCallback(
    (e: unknown, fallback: string) => {
      const why = e instanceof ChatActionError ? e.why : 'refused';
      if (why === 'offline') return setOffline(true);
      // Not allowed any more (I left, was removed, paused): the read shows the chat as it is now.
      if (why === 'gone' || why === 'archived' || why === 'denied') reread();
      say(e instanceof ChatActionError ? e.message : fallback);
    },
    [reread, say],
  );

  const hold = useCallback((id: string) => {
    setWhoId(null);
    setHeldId(id);
  }, []);
  const close = useCallback(() => setHeldId(null), []);
  /** An action reached the server: the no-connection banner of an earlier try goes. */
  const worked = useCallback(() => setOffline(false), []);

  /** A tap in the row of six: mine again takes it off, another one swaps. The menu closes at once. */
  const pickReaction = useCallback(
    (messageId: string, key: ReactionKey) => {
      setHeldId(null);
      const next = nextReactionOnTap(latest.current.reactions[messageId] ?? [], me, key);
      void react(messageId, next).then(worked, (e: unknown) => failed(e, 'Couldn’t add your reaction. Check your connection and try again.'));
    },
    [me, react, failed, worked],
  );

  const openWho = useCallback((id: string) => {
    setHeldId(null);
    setWhoId(id);
  }, []);
  const closeWho = useCallback(() => setWhoId(null), []);
  /** A tap on my own row in "who reacted". */
  const takeOff = useCallback(() => {
    const id = whoId;
    setWhoId(null);
    if (id) void react(id, null).then(worked, (e: unknown) => failed(e, 'Couldn’t add your reaction. Check your connection and try again.'));
  }, [whoId, react, failed, worked]);

  const startEdit = useCallback((m: ActionMessage) => {
    setHeldId(null);
    setNotice(null);
    setEditing({ id: m.id, original: m.body, note: m.imagePaths.length > 0 ? PHOTO_NOTE : undefined, endsAt: Date.parse(m.createdAt) + EDIT_WINDOW_MS, saving: false, failed: null });
  }, []);
  const cancelEdit = useCallback(() => setEditing(null), []);

  /** Rule H: removed or deleted while its words are in the box. The words stay, as a new message. */
  const editGone = useCallback((by: DeletedBy) => {
    setEditing(null);
    setNotice(editGoneLine(by));
  }, []);
  const editingId = editing?.id ?? null;
  const editingNow = editingId === null ? undefined : messages.find((m) => m.id === editingId);
  const editingRemoved = editingNow?.removed === true ? (editingNow.deleted ?? 'coach') : null;
  useEffect(() => {
    if (editingRemoved) editGone(editingRemoved);
  }, [editingRemoved, editGone]);

  const saveEdit = useCallback(
    (body: string) => {
      const now = editing;
      if (!now || now.saving) return;
      setEditing({ ...now, saving: true, failed: null });
      const still = (s: EditState | null) => s !== null && s.id === now.id;
      edit(now.id, body).then(
        () => {
          worked();
          setEditing((s) => (still(s) ? null : s));
        },
        (e: unknown) => {
          const why = e instanceof ChatActionError ? e.why : 'refused';
          if (why === 'gone') {
            // A coach's removal sends no live event: the read brings the grey line.
            reread();
            const by = latest.current.messages.find((m) => m.id === now.id)?.deleted ?? 'coach';
            if (latest.current.editingId === now.id) editGone(by);
            return;
          }
          // The words stay in the box, and Save works again (not after the 15 minutes).
          setEditing((s) => (still(s) && s ? { ...s, saving: false, endsAt: why === 'too_late' ? 0 : s.endsAt, failed: why === 'offline' || why === 'too_late' ? null : why === 'archived' ? 'group_archived' : 'message_edit_failed' } : s));
          if (why === 'offline') setOffline(true);
          // Not allowed (paused, left, removed from the group): the edit stays open, so Save never turns into Send.
          if (why === 'archived' || why === 'denied') reread();
        },
      );
    },
    [editing, edit, reread, editGone, worked],
  );

  const askDelete = useCallback((id: string) => {
    setHeldId(null);
    setAskId(id);
  }, []);
  // Not while the delete is on its way: the box stays, busy, until the server answers.
  const cancelDelete = useCallback(() => {
    if (!deleting) setAskId(null);
  }, [deleting]);
  const confirmDelete = useCallback(() => {
    const id = askId;
    if (!id || deleting) return;
    setDeleting(true);
    remove(id)
      .then(
        // Its words must not stay open in the box either.
        () => {
          worked();
          setEditing((s) => (s?.id === id ? null : s));
        },
        (e: unknown) => failed(e, 'Couldn’t delete the message. Check your connection and try again.'),
      )
      .finally(() => {
        setDeleting(false);
        setAskId(null);
      });
  }, [askId, deleting, remove, failed, worked]);

  return {
    held,
    hold,
    close,
    pickReaction,
    who,
    openWho,
    closeWho,
    takeOff,
    editing,
    startEdit,
    cancelEdit,
    saveEdit,
    notice,
    clearNotice: useCallback(() => setNotice(null), []),
    asking,
    deleting,
    askDelete,
    cancelDelete,
    confirmDelete,
    offline,
    clearOffline: useCallback(() => setOffline(false), []),
  };
}
