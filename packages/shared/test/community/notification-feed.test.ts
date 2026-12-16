import { describe, expect, it } from 'vitest';
import {
  filterNotifications,
  notificationAction,
  notificationBadge,
  notificationWho,
  postTitle,
  sectionNotifications,
  type NotificationItem,
} from '../../src';

const NOW = Date.parse('2026-12-10T12:00:00Z');
const item = (key: string, kind: NotificationItem['kind'], hoursAgo: number, unread = false, extra: Partial<NotificationItem> = {}): NotificationItem => ({
  key,
  kind,
  postId: 'p1',
  commentId: null,
  actorIds: ['a'],
  createdAt: new Date(NOW - hoursAgo * 3_600_000).toISOString(),
  unread,
  ids: [key],
  ...extra,
});

describe('filterNotifications', () => {
  const all = [item('1', 'reaction', 1), item('2', 'comment', 2), item('3', 'reply', 3), item('4', 'coach_post', 4), item('5', 'report', 5)];
  it('All keeps everything', () => expect(filterNotifications(all, 'all')).toHaveLength(5));
  it('Reactions', () => expect(filterNotifications(all, 'reactions').map((i) => i.key)).toEqual(['1']));
  it('Comments includes replies', () => expect(filterNotifications(all, 'comments').map((i) => i.key)).toEqual(['2', '3']));
  it('Messages is the coach posts', () => expect(filterNotifications(all, 'messages').map((i) => i.key)).toEqual(['4']));
});

describe('sectionNotifications', () => {
  it('puts unread in New, under 7 days in This week, older in Earlier, with counts', () => {
    const items = [item('u', 'reaction', 2, true), item('w', 'comment', 24 * 6), item('e1', 'reaction', 24 * 7), item('e2', 'reaction', 24 * 30)];
    const s = sectionNotifications(items, (i) => i.unread, NOW);
    expect(s.map((x) => [x.key, x.title, x.count])).toEqual([
      ['new', 'New', 1],
      ['week', 'This week', 1],
      ['earlier', 'Earlier', 2],
    ]);
    expect(s[2]!.items.map((i) => i.key)).toEqual(['e1', 'e2']);
  });
  it('leaves empty groups out and uses the caller\'s unread test', () => {
    const items = [item('a', 'reaction', 1), item('b', 'reaction', 2)];
    expect(sectionNotifications(items, () => false, NOW).map((x) => x.key)).toEqual(['week']);
    expect(sectionNotifications(items, (i) => i.key === 'a', NOW).map((x) => [x.key, x.count])).toEqual([['new', 1], ['week', 1]]);
    expect(sectionNotifications([], () => false, NOW)).toEqual([]);
  });
});

describe('notificationWho', () => {
  it('names one, two, or "N others"', () => {
    expect(notificationWho(['Luis'])).toBe('Luis');
    expect(notificationWho(['Luis', 'Sam'])).toBe('Luis and Sam');
    expect(notificationWho(['Luis', 'Sam', 'Vi'], 3)).toBe('Luis and 2 others');
    expect(notificationWho(['Luis'], 2)).toBe('Luis and 1 other');
    expect(notificationWho([])).toBe('Someone');
  });
});

describe('notificationAction and badge', () => {
  it('words each kind', () => {
    expect(notificationAction({ kind: 'reaction', commentId: null })).toBe('reacted to your post');
    expect(notificationAction({ kind: 'reaction', commentId: 'c' })).toBe('reacted to your comment');
    expect(notificationAction({ kind: 'comment', commentId: null })).toBe('commented on your post');
    expect(notificationAction({ kind: 'reply', commentId: 'c' })).toBe('replied to your comment');
    expect(notificationAction({ kind: 'coach_post', commentId: null })).toBe('posted in the community');
  });
  it('badges reactions and comments', () => {
    expect(notificationBadge('reaction')).toBe('reaction');
    expect(notificationBadge('comment')).toBe('comment');
    expect(notificationBadge('coach_post')).toBe('comment');
    expect(notificationBadge('report')).toBeNull();
  });
});

describe('postTitle', () => {
  it('takes the first non-empty line and cuts long ones', () => {
    expect(postTitle('\n  Hit a 5K PR\nmore')).toBe('Hit a 5K PR');
    expect(postTitle('x'.repeat(60), 10)).toBe('xxxxxxxxx…');
    expect(postTitle('   ')).toBeNull();
    expect(postTitle(null)).toBeNull();
  });
});
