// Reactions and editing on chat messages (plan ~/sovafit-ops/plans/chat-actions.md §2, §6). The limits mirror the
// database (20261224192000). The server's answer always wins over these checks: they only decide what to offer.
import { REACTIONS, summarizeReactions, type ReactionKey, type ReactionSummary } from '../community/reactions';

/** The sender can change the words for 15 minutes after the server stamped the message. */
export const EDIT_WINDOW_MS = 15 * 60_000;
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

export const MESSAGE_REACTION_KEYS: readonly ReactionKey[] = REACTIONS.map((r) => r.key);
