import type { NotificationItem } from './notifications';

// The notifications screen's pure logic: filter chips, the New / This week / Earlier groups, the sentence parts and the post title line.

export type NotificationFilter = 'all' | 'reactions' | 'comments' | 'messages';

export const NOTIFICATION_FILTERS: readonly { key: NotificationFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'reactions', label: 'Reactions' },
  { key: 'comments', label: 'Comments' },
  { key: 'messages', label: 'Messages' },
];

/** Reactions = reactions; Comments = comments and replies; Messages = what the coach posted; All = everything. */
export function filterNotifications(items: readonly NotificationItem[], filter: NotificationFilter): NotificationItem[] {
  switch (filter) {
    case 'all':
      return [...items];
    case 'reactions':
      return items.filter((i) => i.kind === 'reaction');
    case 'comments':
      return items.filter((i) => i.kind === 'comment' || i.kind === 'reply');
    case 'messages':
      return items.filter((i) => i.kind === 'coach_post');
  }
}

export type NotificationSectionKey = 'new' | 'week' | 'earlier';
export type NotificationSection = { key: NotificationSectionKey; title: string; count: number; items: NotificationItem[] };

const WEEK_MS = 7 * 86_400_000;
const SECTION_TITLES: Record<NotificationSectionKey, string> = { new: 'New', week: 'This week', earlier: 'Earlier' };

/** New = unread; the rest by age: under 7 days = This week, older = Earlier. Empty groups are left out; order is kept. */
export function sectionNotifications(items: readonly NotificationItem[], isUnread: (item: NotificationItem) => boolean, nowMs: number): NotificationSection[] {
  const buckets: Record<NotificationSectionKey, NotificationItem[]> = { new: [], week: [], earlier: [] };
  for (const item of items) {
    const age = nowMs - Date.parse(item.createdAt);
    buckets[isUnread(item) ? 'new' : age < WEEK_MS ? 'week' : 'earlier'].push(item);
  }
  return (['new', 'week', 'earlier'] as const)
    .filter((key) => buckets[key].length > 0)
    .map((key) => ({ key, title: SECTION_TITLES[key], count: buckets[key].length, items: buckets[key] }));
}

/** "Luis", "Luis and Sam", "Luis and 3 others" (names newest first; `total` is everyone involved). */
export function notificationWho(names: readonly string[], total: number = names.length): string {
  const count = Math.max(total, names.length);
  const first = names[0] ?? 'Someone';
  if (count <= 1) return first;
  if (count === 2 && names[1]) return `${first} and ${names[1]}`;
  const others = count - 1;
  return `${first} and ${others} ${others === 1 ? 'other' : 'others'}`;
}

/** What they did, without the name: "reacted to your post". */
export function notificationAction(item: Pick<NotificationItem, 'kind' | 'commentId'>): string {
  switch (item.kind) {
    case 'reaction':
      return `reacted to ${item.commentId ? 'your comment' : 'your post'}`;
    case 'comment':
      return 'commented on your post';
    case 'reply':
      return 'replied to your comment';
    case 'coach_post':
      return 'posted in the community';
    case 'report':
      return 'reported something in the community';
  }
}

/** The small badge on the avatar: a heart for reactions, a speech bubble for comments, replies and coach posts; none for reports. */
export function notificationBadge(kind: NotificationItem['kind']): 'reaction' | 'comment' | null {
  if (kind === 'reaction') return 'reaction';
  return kind === 'report' ? null : 'comment';
}

/** The post's first line, cut to `max` characters with an ellipsis; null when there is no text. */
export function postTitle(body: string | null | undefined, max = 48): string | null {
  const line = (body ?? '').split('\n').map((l) => l.trim()).find((l) => l.length > 0);
  if (!line) return null;
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
