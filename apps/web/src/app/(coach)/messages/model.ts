import { deletedLine, listPreviewLine, smartFilter, unreadCount, type DeletedBy } from '@caltracker/shared';

export const PHOTO_PREVIEW = '📷 Photo';

/** One line for the inbox: the text, or "📷 Photo" for a message that is only photos. */
export function previewOf(body: string, imagePaths: string[]): string {
  const text = body.replace(/\s+/g, ' ').trim();
  if (text) return text;
  return imagePaths.length > 0 ? PHOTO_PREVIEW : '';
}

export type InboxRow = {
  clientId: string;
  name: string;
  conversationId: string | null;
  lastMessageAt: string | null;
  preview: string;
  /** True when the coach sent the latest message (shown as "You: ..."). */
  lastFromMe: boolean;
  unread: number;
};

type LatestMessage = { body: string; imagePaths: string[]; senderId: string };
type StampedMessage = { senderId: string; createdAt: string; deletedAt?: string | null };

/**
 * Current clients as inbox rows: those with messages first (latest first), then those without, by name. The unread
 * count is the other person's messages after the coach's last read of that conversation, without deleted ones.
 */
export function buildInbox(input: {
  me: string;
  clients: { id: string; name: string }[];
  conversations: { id: string; clientId: string; lastMessageAt: string | null }[];
  /** The latest message of each conversation, by conversation id. `deleted`: its sender deleted it. */
  latest: ReadonlyMap<string, LatestMessage & { deleted?: boolean }>;
  /** Recent messages by conversation id, used to count unread. */
  recent: ReadonlyMap<string, StampedMessage[]>;
  /** The coach's last_read_at by conversation id. */
  reads: ReadonlyMap<string, string>;
  /** Unread counts worked out some other way (for conversations whose messages are not in `recent`). */
  unreadOverride?: ReadonlyMap<string, number>;
}): InboxRow[] {
  const byClient = new Map(input.conversations.map((c) => [c.clientId, c]));
  const rows = input.clients.map((client): InboxRow => {
    const conv = byClient.get(client.id);
    const last = conv ? input.latest.get(conv.id) : undefined;
    const unread = !conv
      ? 0
      : (input.unreadOverride?.get(conv.id) ?? unreadCount(input.recent.get(conv.id) ?? [], input.me, input.reads.get(conv.id) ?? null));
    return {
      clientId: client.id,
      name: client.name,
      conversationId: conv?.id ?? null,
      lastMessageAt: conv?.lastMessageAt ?? null,
      preview: last ? (last.deleted ? deletedLine('sender', last.senderId === input.me) : previewOf(last.body, last.imagePaths)) : '',
      // "You deleted this message" already says who; no "You: " in front of it.
      lastFromMe: last ? last.senderId === input.me && !last.deleted : false,
      unread,
    };
  });
  return rows.sort((a, b) => {
    if (a.lastMessageAt && b.lastMessageAt) return Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt);
    if (a.lastMessageAt) return -1;
    if (b.lastMessageAt) return 1;
    return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  });
}

/**
 * The inbox rows to show: unread only when asked, then the shared smart search on the client's name (typos, partial
 * words, any word order), best match first. A blank query keeps the inbox order.
 */
export function filterInbox(rows: InboxRow[], opts: { unreadOnly: boolean; query: string }): InboxRow[] {
  return smartFilter(opts.unreadOnly ? rows.filter((r) => r.unread > 0) : rows, opts.query, (r) => r.name);
}

/** "3", or "99+" past 99. */
export const badgeText = (n: number): string => (n > 99 ? '99+' : String(n));

/**
 * Whether the reply box holds something to send: text or photos, and not only the text it was started with (a bare
 * "About your Lunch today (12:15 pm): " from the Food tab says nothing yet).
 */
export function canSendDraft(body: string, photoCount: number, startedWith = ''): boolean {
  if (photoCount > 0) return true;
  const text = body.trim();
  return text !== '' && text !== startedWith.trim();
}

export type GroupRow = {
  id: string;
  name: string;
  lastMessageAt: string | null;
  preview: string;
  lastFromMe: boolean;
  unread: number;
  archived: boolean;
};

/** Group chats as inbox rows: live ones first (latest message first, then by name), archived ones last. */
export function buildGroupRows(input: {
  me: string;
  groups: { id: string; name: string; lastMessageAt: string | null; archivedAt: string | null }[];
  /** `deleted`: who deleted the latest message (its sender, or a coach removing it), or null. */
  latest: ReadonlyMap<string, LatestMessage & { deleted: DeletedBy | null }>;
  unread: ReadonlyMap<string, number>;
}): GroupRow[] {
  const rows = input.groups.map((g): GroupRow => {
    const last = input.latest.get(g.id);
    return {
      id: g.id,
      name: g.name,
      lastMessageAt: g.lastMessageAt,
      preview: last ? listPreviewLine({ body: last.body, imagePaths: last.imagePaths, mine: last.senderId === input.me, deleted: last.deleted }) : '',
      // "You deleted this message" already says who; no "You: " in front of it.
      lastFromMe: last ? last.senderId === input.me && last.deleted === null : false,
      unread: g.archivedAt ? 0 : (input.unread.get(g.id) ?? 0),
      archived: g.archivedAt !== null,
    };
  });
  return rows.sort(
    (a, b) =>
      Number(a.archived) - Number(b.archived) ||
      Date.parse(b.lastMessageAt ?? '1970-01-01') - Date.parse(a.lastMessageAt ?? '1970-01-01') ||
      a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
  );
}

/** Sent on the window when an open group chat is marked read: group reads have no Realtime event of their own. */
export const GROUP_READ_EVENT = 'sovafit:group-read';

/** The unread count a group row shows: none for the open group, or one opened since the list was read. */
export function shownGroupUnread(group: { id: string; unread: number }, openId: string | null | undefined, seen: ReadonlySet<string>): number {
  return group.id === openId || seen.has(group.id) ? 0 : group.unread;
}
