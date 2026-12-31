// Pure rules of the client's group chats (screens in app/(app)/messages). Unit tested.
import { applyMessageReaction, deletedLine, isReactionKey, mergeFresh, type DeletedBy, type Message, type MessageReactionRow, type ReactionKey } from '@caltracker/shared';

/**
 * `removed`: deleted, by its sender or a coach (`deleted` says which). `expired`: its photos are past the 90 days
 * groups keep them. `editedAt` / `deletedAt` also order two copies of one message (see replaceThread).
 */
export type GroupMessage = Message & {
  removed?: boolean;
  expired?: boolean;
  editedAt?: string | null;
  deletedAt?: string | null;
  deleted?: DeletedBy | null;
};

export type GroupMember = { userId: string; name: string; role: 'coach' | 'admin' | 'client'; avatarPath?: string | null };

export type GroupMessageRow = {
  id: string;
  sender_id: string;
  body: string;
  image_paths: string[];
  client_msg_id: string;
  created_at: string;
  deleted_at: string | null;
  images_expired_at: string | null;
  /** Absent in a live event from a database that has no chat actions yet. */
  edited_at?: string | null;
  reply_to_id?: string | null;
  deleted_by?: string | null;
};

/** Who deleted it: the sender, or (anyone else, or unknown) a coach. Null while it is not deleted. */
const deletedBy = (r: GroupMessageRow): DeletedBy | null => (r.deleted_at === null ? null : r.deleted_by === r.sender_id ? 'sender' : 'coach');

export const toGroupMessage = (r: GroupMessageRow): GroupMessage => ({
  id: r.id,
  senderId: r.sender_id,
  body: r.body,
  imagePaths: r.image_paths,
  clientMsgId: r.client_msg_id,
  createdAt: r.created_at,
  ...(r.reply_to_id ? { replyToId: r.reply_to_id } : null),
  removed: r.deleted_at !== null,
  expired: r.images_expired_at !== null,
  editedAt: r.edited_at ?? null,
  deletedAt: r.deleted_at,
  deleted: deletedBy(r),
});

/**
 * The thread after a fresh read of the latest page: what the server returned, plus whatever Realtime or a send added
 * while it was being read. Never a merge with the old list: a removed or blocked message only disappears this way.
 * Of two copies of one message the newer edit or delete stays, whichever side it came from.
 */
export function replaceThread(fetched: GroupMessage[], arrived: GroupMessage[], changed: GroupMessage[] = []): GroupMessage[] {
  return changed.reduce(applyChanged, mergeFresh(mergeFresh([], fetched), arrived));
}

/**
 * A live change to a message already sent (edited, or deleted by its sender). Only a message on screen changes: an
 * old one, earlier than the page shown, must not appear on its own in the middle of the thread.
 */
export function applyChanged(list: GroupMessage[], message: GroupMessage): GroupMessage[] {
  return list.some((m) => m.id === message.id) ? mergeFresh(list, [message]) : list;
}

export type GroupReactionRow = { message_id: string; user_id: string; reaction: string | null; updated_at: string };
/** Each message's reactions, one row a person (`reaction` null = taken off). Names are not needed to draw the pill. */
export type ReactionsByMessage = Readonly<Record<string, MessageReactionRow[]>>;

/** An emoji this build does not know is read as no reaction, so the pill never draws a blank. */
export const toReaction = (r: GroupReactionRow): MessageReactionRow => ({
  userId: r.user_id,
  reaction: isReactionKey(r.reaction) ? r.reaction : null,
  updatedAt: r.updated_at,
  name: '',
});

export function reactionsByMessage(rows: readonly GroupReactionRow[]): ReactionsByMessage {
  let out: ReactionsByMessage = {};
  for (const r of rows) out = applyReactionRow(out, r);
  return out;
}

/** One live change: that person's row for that message is replaced; an older change than the one held is ignored. */
export function applyReactionRow(map: ReactionsByMessage, row: GroupReactionRow): ReactionsByMessage {
  return { ...map, [row.message_id]: applyMessageReaction(map[row.message_id] ?? [], toReaction(row)) };
}

/**
 * My own tap, shown before the server answers: the row to hold meanwhile. Its time is just after the row it replaces
 * (or the oldest possible when I had none), never the phone's clock, so the server's own row always wins when it
 * arrives, whatever the phone thinks the time is.
 */
export function ownReactionRow(map: ReactionsByMessage, messageId: string, userId: string, reaction: ReactionKey | null): GroupReactionRow {
  const held = map[messageId]?.find((r) => r.userId === userId);
  const at = held ? Date.parse(held.updatedAt) + 1 : 0;
  return { message_id: messageId, user_id: userId, reaction, updated_at: new Date(at).toISOString() };
}

/**
 * The tap did not reach the server (rule J): my row goes back to what it was. Left alone when something newer than
 * the tap is held by now (the server's own row, or a later tap of mine).
 */
export function undoOwnReaction(map: ReactionsByMessage, shown: GroupReactionRow, before: MessageReactionRow | null): ReactionsByMessage {
  const rows = map[shown.message_id] ?? [];
  const now = rows.find((r) => r.userId === shown.user_id);
  if (!now || now.updatedAt !== shown.updated_at || now.reaction !== shown.reaction) return map;
  return { ...map, [shown.message_id]: before ? rows.map((r) => (r.userId === shown.user_id ? before : r)) : rows.filter((r) => r.userId !== shown.user_id) };
}

/** Someone I just blocked: their reactions go from every message at once (the server hides them from now on). */
export function withoutReactionsOf(map: ReactionsByMessage, userId: string): ReactionsByMessage {
  return Object.fromEntries(Object.entries(map).map(([id, rows]) => [id, rows.filter((r) => r.userId !== userId)]));
}

/**
 * A photo open full screen stays only while its message is still shown with it: not once the message was deleted or
 * removed, or left the thread (a coach removed it, I blocked its sender, I am no longer in the group).
 */
export function photoStillShown(messages: readonly GroupMessage[], messageId: string): boolean {
  return messages.some((m) => m.id === messageId && m.removed !== true);
}

/**
 * After a fresh read of the reactions of `messageIds`: those messages take what the server returned (a message with
 * none left loses its pill), the others keep what is held, and changes that arrived live during the read are applied.
 */
export function replaceReactions(held: ReactionsByMessage, messageIds: readonly string[], fetched: readonly GroupReactionRow[], arrived: readonly GroupReactionRow[]): ReactionsByMessage {
  const covered = new Set(messageIds);
  let out: ReactionsByMessage = Object.fromEntries(Object.entries(held).filter(([id]) => !covered.has(id)));
  for (const r of fetched) out = applyReactionRow(out, r);
  for (const r of arrived) out = applyReactionRow(out, r);
  return out;
}

export function senderName(members: readonly GroupMember[], userId: string): string {
  return members.find((m) => m.userId === userId)?.name || 'Former member';
}

export const memberCountLabel = (n: number): string => `${n} ${n === 1 ? 'member' : 'members'}`;

export type MemberRow = { userId: string; label: string; name: string; avatarPath: string | null; isCoach: boolean; isAdmin: boolean; self: boolean; opensCard: boolean };

/**
 * The group info list. A row opens the member's Community profile card only when I'm in the community, and never for
 * someone I blocked (Community hides them too); the card itself returns only what I may see.
 */
export function memberRows(members: readonly GroupMember[], me: string, blocked: ReadonlySet<string>, inCommunity: boolean): MemberRow[] {
  return members.map((m) => {
    const name = senderName(members, m.userId);
    const self = m.userId === me;
    return {
      userId: m.userId,
      label: self ? 'You' : name,
      name,
      // No photo for someone I blocked, so none is signed or shown.
      avatarPath: !self && blocked.has(m.userId) ? null : (m.avatarPath ?? null),
      isCoach: m.role === 'coach',
      isAdmin: m.role === 'admin',
      self,
      opensCard: inCommunity && !blocked.has(m.userId),
    };
  });
}

/** What a long press offers. Coaches can't be blocked (database rule). */
export function canActOn(members: readonly GroupMember[], senderId: string, me: string): { report: boolean; block: boolean } {
  if (senderId === me) return { report: false, block: false };
  return { report: true, block: members.find((m) => m.userId === senderId)?.role !== 'coach' };
}

/** The chats list line. A message its sender deleted says so, from my side; a coach's removal keeps "Message removed". */
export function groupPreview(m: { body: string; imagePaths: string[]; removed?: boolean; deleted?: DeletedBy | null; mine?: boolean }): string {
  if (m.deleted) return deletedLine(m.deleted, m.mine === true);
  if (m.removed) return deletedLine('coach', false);
  return m.body || (m.imagePaths.length > 0 ? 'Photo' : '');
}

/** True the first time a set of unsignable paths is seen (and remembers it), so a lasting failure reloads only once. */
export function isNewLostSet(seen: Set<string>, paths: readonly string[]): boolean {
  const key = [...paths].sort().join('|');
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

/** Signed icon links by path, kept for `ttlMs` (shorter than the link's life) so a list does not sign the same icon on every render. */
export function createIconUrlCache(ttlMs: number) {
  const items = new Map<string, { url: string; at: number }>();
  return {
    get: (path: string, now: number): string | undefined => {
      const hit = items.get(path);
      return hit && now - hit.at <= ttlMs ? hit.url : undefined;
    },
    set: (path: string, url: string, now: number): void => void items.set(path, { url, at: now }),
    drop: (path: string): void => void items.delete(path),
  };
}

/** I am an admin of this group (a coach is not: the coach manages from the website). */
export const isGroupAdmin = (members: readonly GroupMember[], me: string): boolean => members.some((m) => m.userId === me && m.role === 'admin');

/** An admin removes someone else's message, never a coach's (the database refuses it too). */
export function canRemoveOthers(members: readonly GroupMember[], senderId: string, me: string): boolean {
  if (senderId === me || !isGroupAdmin(members, me)) return false;
  const sender = members.find((m) => m.userId === senderId);
  return sender?.role !== 'coach';
}

/**
 * The picture beside a sender's bubble: their avatar thumbnail path, or null for initials: none set, someone I blocked,
 * a former member, or the largest text size (the words need the width).
 */
export function senderPicturePath(members: readonly GroupMember[], senderId: string, me: string, blocked: ReadonlySet<string>, largeText: boolean): string | null {
  if (largeText || senderId === me || blocked.has(senderId)) return null;
  return members.find((m) => m.userId === senderId)?.avatarPath ?? null;
}
