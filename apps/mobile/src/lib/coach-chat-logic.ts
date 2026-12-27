// Pure rules of the client's private chat with their coach around edited and deleted messages (chat actions, display
// only: plan chat-actions §3 and §6). Unit tested.
import { mergeFresh, seenMessageId, type DeletedBy, type Message } from '@caltracker/shared';

export type CoachMessageRow = {
  id: string;
  sender_id: string;
  body: string;
  image_paths: string[];
  client_msg_id: string;
  created_at: string;
  /** Absent in a live event from a database that has no chat actions yet. */
  edited_at?: string | null;
  deleted_at?: string | null;
};

/**
 * `removed`: its sender deleted it (the row stays, with fallback words for old builds and no photos). `editedAt` /
 * `deletedAt` also order two copies of one message, so a slow read never undoes a newer edit or delete (mergeFresh).
 */
export type CoachMessage = Message & {
  removed: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  deleted: DeletedBy | null;
};

export const toCoachMessage = (r: CoachMessageRow): CoachMessage => {
  const deletedAt = r.deleted_at ?? null;
  return {
    id: r.id,
    senderId: r.sender_id,
    body: r.body,
    imagePaths: r.image_paths,
    clientMsgId: r.client_msg_id,
    createdAt: r.created_at,
    removed: deletedAt !== null,
    editedAt: r.edited_at ?? null,
    deletedAt,
    // Only the sender can delete in a private chat (delete_own_message); a coach has no "remove" here.
    deleted: deletedAt !== null ? 'sender' : null,
  };
};

/** The ids whose reactions to read: every message shown, plus the ones a read has just returned. Each once. */
export function heldMessageIds(shown: readonly { id: string }[], justRead: readonly string[]): string[] {
  return [...new Set([...shown.map((m) => m.id), ...justRead])];
}

const at = (m: { createdAt: string }) => Date.parse(m.createdAt);

/**
 * The thread after a fresh read: what the server returned, plus what a send or Realtime brought while it was being
 * read. Never a merge with the old list: a message whose delete was missed (phone asleep or offline) only loses its
 * words this way. `more`: there are older messages than the ones read; then something that arrived for an older
 * message is left out, so it cannot stand alone above a gap ("Show earlier" reads it).
 */
export function replaceCoachThread(fetched: CoachMessage[], arrived: CoachMessage[], more: boolean): CoachMessage[] {
  const list = mergeFresh([], fetched);
  const oldest = list[0];
  return mergeFresh(list, more && oldest ? arrived.filter((m) => at(m) >= at(oldest)) : arrived);
}

/**
 * One message from a send or from Realtime: a new one is added, a held one changes (the newer edit or delete stays).
 * A change to a message older than the ones held, while there are older ones to show, is left out: on its own at the
 * top it would hide the messages between it and the rest from "Show earlier", which reads back from the oldest held.
 */
export function applyLive(list: CoachMessage[], message: CoachMessage, more: boolean): CoachMessage[] {
  const oldest = list[0];
  if (more && oldest && at(message) < at(oldest) && !list.some((m) => m.id === message.id)) return list;
  return mergeFresh(list, [message]);
}

/** Only where it is already held (an earlier page must not be undone by, or add, anything else). */
export function applyIfHeld(list: CoachMessage[], message: CoachMessage): CoachMessage[] {
  return list.some((m) => m.id === message.id) ? mergeFresh(list, [message]) : list;
}

/**
 * Where "Seen" sits: on my latest message the coach has read that is still there. A message I deleted never carries
 * it ("You deleted this message" shows only the time), so it moves to the one before, as on the website.
 */
export function seenCoachMessageId(messages: CoachMessage[], me: string, theirReadAt: string | null): string | null {
  return seenMessageId(messages.filter((m) => !m.deletedAt), me, theirReadAt);
}

/**
 * The thread after a fresh read, when "Show earlier" added pages while that read was on its way: those pages stay
 * under it, as long as the read reached back to where they begin (`anchor`: the oldest message held when the read
 * began). When it stopped short they are left out, never shown above a gap. `arrived`: what a send or Realtime
 * brought meanwhile (an edit or delete of a kept message stays).
 */
export function keepEarlierPages(fresh: CoachMessage[], pages: CoachMessage[][], arrived: CoachMessage[], anchor: CoachMessage | null): CoachMessage[] | null {
  const oldest = fresh[0];
  if (pages.length === 0 || !oldest || !anchor || at(oldest) > at(anchor)) return null;
  return arrived.reduce(applyIfHeld, mergeFresh(fresh, pages.flat()));
}
