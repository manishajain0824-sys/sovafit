// Reactions, editing and deleting chat messages (plan ~/sovafit-ops/plans/chat-actions.md §2, §6). The limits mirror
// the database (20261229400400 for editing, 20261230920000 for deleting). The server's answer always wins over these checks: they only decide what to offer.
import { REACTIONS, summarizeReactions, type ReactionKey, type ReactionSummary } from '../community/reactions';

/** The sender can change the words for 15 minutes after the server stamped the message. */
export const EDIT_WINDOW_MS = 15 * 60_000;
/** The sender can delete their own message for 2 days after the server stamped it (group and private chats). */
export const DELETE_WINDOW_MS = 2 * 24 * 60 * 60_000;
export const MESSAGE_BODY_MAX = 4000;

export type EditableMessage = {
  senderId: string;
  viewerId: string;
  createdAt: string;
  deletedAt: string | null;
};

/** Milliseconds left to edit a message created at `createdAt` (0 when over, or when the time cannot be read). */
export function editWindowLeftMs(createdAt: string, nowIso: string): number {
  const created = Date.parse(createdAt);
  const now = Date.parse(nowIso);
  if (Number.isNaN(created) || Number.isNaN(now)) return 0;
  return Math.max(0, created + EDIT_WINDOW_MS - now);
}

/** Whether to offer Edit: your own message, not deleted, inside the window. */
export function canEditMessage(m: EditableMessage, nowIso: string): boolean {
  return m.senderId === m.viewerId && m.deletedAt === null && editWindowLeftMs(m.createdAt, nowIso) > 0;
}

/** Whether to offer Delete: your own message, not deleted, inside the 2 days (never when the time cannot be read). */
export function canDeleteMessage(m: EditableMessage, nowIso: string): boolean {
  const created = Date.parse(m.createdAt);
  const now = Date.parse(nowIso);
  if (Number.isNaN(created) || Number.isNaN(now)) return false;
  return m.senderId === m.viewerId && m.deletedAt === null && created + DELETE_WINDOW_MS > now;
}

/** The small word under an edited message, or null. */
export function editedLabel(editedAt: string | null | undefined): string | null {
  return editedAt ? 'Edited' : null;
}

/** One person's reaction to one message. `reaction` null = they took it off (the row stays, see the plan §1). */
export type MessageReactionRow = { userId: string; reaction: ReactionKey | null; updatedAt: string; name: string };

/** The bar under a message: each used reaction in the fixed order with its count; mine is flagged. */
export function messageReactionSummary(rows: readonly MessageReactionRow[], viewerId: string): ReactionSummary[] {
  return summarizeReactions(
    rows.flatMap((r) => (r.reaction === null ? [] : [{ userId: r.userId, reaction: r.reaction, createdAt: r.updatedAt, name: r.name }])),
    viewerId,
  );
}

/** What to send to set_*_reaction after a tap: null when it is already mine (take it off), else the key. */
export function nextReactionOnTap(rows: readonly MessageReactionRow[], viewerId: string, key: ReactionKey): ReactionKey | null {
  return rows.find((r) => r.userId === viewerId)?.reaction === key ? null : key;
}

/** Merges one live or local change: the person's row is replaced; an older update than the one held is ignored. */
export function applyMessageReaction(rows: readonly MessageReactionRow[], change: MessageReactionRow): MessageReactionRow[] {
  const held = rows.find((r) => r.userId === change.userId);
  if (!held) return [...rows, change];
  if (Date.parse(change.updatedAt) < Date.parse(held.updatedAt)) return [...rows];
  return rows.map((r) => (r.userId === change.userId ? change : r));
}

/**
 * Joins a read of the reactions still on (taken-off rows are not read) into what the thread holds for one message.
 * Each snapshot row merges like a live change (an older one never wins). A held reaction missing from the snapshot was
 * taken off while the page was away, so it goes, unless `untouched(userId)` says a live change or tap for that person
 * came after the read began (then the held row is newer than the snapshot). A held taken-off marker stays: it keeps
 * an older row from coming back. A person `pinned` (my own tap that is still being saved, or made after the read began)
 * keeps the held row whatever the snapshot says: my tap is dated before any server row, so the date can't decide.
 */
export function reconcileMessageReactions(
  held: readonly MessageReactionRow[],
  snapshot: readonly MessageReactionRow[],
  untouched: (userId: string) => boolean,
  pinned: (userId: string) => boolean = () => false,
): MessageReactionRow[] {
  const inSnapshot = new Set(snapshot.map((r) => r.userId));
  const kept = held.filter((r) => pinned(r.userId) || inSnapshot.has(r.userId) || r.reaction === null || !untouched(r.userId));
  return snapshot.filter((r) => !pinned(r.userId)).reduce<MessageReactionRow[]>((rows, r) => applyMessageReaction(rows, r), kept);
}

export const MESSAGE_REACTION_KEYS: readonly ReactionKey[] = REACTIONS.map((r) => r.key);
