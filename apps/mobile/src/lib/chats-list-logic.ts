// Pure rules of the client's Chats list (app/(app)/messages/index.tsx): rows, filters, counts, order, time labels. Unit tested.
import { badgeLabel, deletedLine, diffDays, formatPlainDayMonthInYear, formatTimeOfDay, localDateOf } from '@caltracker/shared';
import type { GroupSummary } from './groups-api';

export type ChatFilter = 'all' | 'unread' | 'groups';

/** The coach conversation as the list needs it (from use-messages and the coach profile). */
export type CoachChatInput = { name: string; avatarUrl: string | null; lastBody: string; lastAt: string | null; unread: number };

export type ChatRow = {
  kind: 'coach' | 'group';
  id: string;
  name: string;
  /** "Sender: text" when the sender is known; otherwise the text. */
  preview: string;
  timeLabel: string;
  unread: number;
  /** The badge text ("99+" past 99), '' when nothing is unread. */
  unreadLabel: string;
  sortAt: number;
  href: string;
  iconPath: string | null;
  avatarUrl: string | null;
};

/** Time today, "Yesterday", else "10 Dec" (with the year when not this year). Empty without a time. */
export function chatTimeLabel(iso: string | null, now: string, timeZone: string): string {
  if (!iso) return '';
  const day = localDateOf(iso, timeZone);
  const today = localDateOf(now, timeZone);
  const ago = diffDays(day, today);
  if (ago <= 0) return formatTimeOfDay(iso, timeZone);
  if (ago === 1) return 'Yesterday';
  return formatPlainDayMonthInYear(day, today);
}

const at = (iso: string | null): number => (iso ? Date.parse(iso) : 0);

export function buildChatRows(input: {
  coach: CoachChatInput | null;
  groups: readonly GroupSummary[];
  now: string;
  timeZone: string;
}): ChatRow[] {
  const rows: ChatRow[] = [];
  const { coach } = input;
  if (coach) {
    rows.push({
      kind: 'coach',
      id: 'coach',
      name: coach.name.trim() || 'Your coach',
      preview: coach.lastBody || 'No messages yet',
      timeLabel: chatTimeLabel(coach.lastAt, input.now, input.timeZone),
      unread: coach.unread,
      unreadLabel: badgeLabel(coach.unread) ?? '',
      sortAt: at(coach.lastAt),
      href: '/coach/chat',
      iconPath: null,
      avatarUrl: coach.avatarUrl,
    });
  }
  for (const g of input.groups) {
    rows.push({
      kind: 'group',
      id: g.id,
      name: g.name,
      preview: g.archived ? 'Archived' : g.preview || 'No messages yet',
      timeLabel: chatTimeLabel(g.lastMessageAt, input.now, input.timeZone),
      unread: g.unread,
      unreadLabel: badgeLabel(g.unread) ?? '',
      sortAt: at(g.lastMessageAt),
      href: `/messages/group/${g.id}`,
      iconPath: g.iconPath,
      avatarUrl: null,
    });
  }
  // Latest activity first; Array.sort is stable, so ties keep the coach first, then the groups' own order.
  return rows.sort((a, b) => b.sortAt - a.sortAt);
}

export function filterRows(rows: readonly ChatRow[], filter: ChatFilter): ChatRow[] {
  if (filter === 'unread') return rows.filter((r) => r.unread > 0);
  if (filter === 'groups') return rows.filter((r) => r.kind === 'group');
  return [...rows];
}

/** Unread = conversations with something unread (not messages). */
export function filterCounts(rows: readonly ChatRow[]): { unread: number; groups: number } {
  return { unread: rows.filter((r) => r.unread > 0).length, groups: rows.filter((r) => r.kind === 'group').length };
}

/** Chats and groups whose name holds the typed words (case and outer spaces aside). Names only, on the phone. */
export function searchRows(rows: readonly ChatRow[], query: string): ChatRow[] {
  const wanted = query.trim().toLocaleLowerCase();
  return wanted ? rows.filter((r) => r.name.toLocaleLowerCase().includes(wanted)) : [...rows];
}

export function emptyCopy(filter: ChatFilter, query = ''): string {
  if (query.trim()) return 'No matches';
  if (filter === 'unread') return 'You’re all caught up.';
  if (filter === 'groups') return 'No group chats yet.';
  return 'No chats yet.';
}

/**
 * The coach row's input from the thread already in memory (no extra request): the newest message, sent or still
 * sending. A deleted one says so from `me`'s side, like a group's line (a message with no sender yet is mine).
 */
export function coachChatInput(
  items: readonly { body: string; imagePaths: string[]; createdAt: string; senderId?: string; removed?: boolean }[],
  profile: { name: string; avatarUrl: string | null } | null,
  unread: number,
  me: string | null = null,
): CoachChatInput {
  let last: (typeof items)[number] | null = null;
  for (const m of items) if (last === null || Date.parse(m.createdAt) > Date.parse(last.createdAt)) last = m;
  const words = (m: (typeof items)[number]) =>
    m.removed ? deletedLine('sender', m.senderId === undefined || m.senderId === me) : m.body || (m.imagePaths.length > 0 ? 'Photo' : '');
  return {
    name: profile?.name ?? '',
    avatarUrl: profile?.avatarUrl ?? null,
    lastBody: last ? words(last) : '',
    lastAt: last?.createdAt ?? null,
    unread,
  };
}

/** "name, last message, time, N unread" for screen readers. */
export function chatRowLabel(r: ChatRow): string {
  return [r.name, r.preview, r.timeLabel, r.unread > 0 ? `${r.unread} unread` : ''].filter(Boolean).join(', ');
}
