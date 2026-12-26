// Pure rules of the client's private chat with their coach around edited and deleted messages (chat actions, display
// only: plan chat-actions §3 and §6). Unit tested.
import type { DeletedBy, Message } from '@caltracker/shared';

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
