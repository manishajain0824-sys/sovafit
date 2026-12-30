import { describe, expect, it } from 'vitest';
import { buildChatRows, coachChatInput,chatRowLabel, chatTimeLabel, emptyCopy, filterCounts, filterRows, searchRows } from './chats-list-logic';

const NOW = '2026-12-16T15:00:00Z';
const TZ = 'UTC';

const coach = { name: 'Dana Coach', avatarUrl: null, lastBody: 'See you Monday', lastAt: '2026-12-16T09:30:00Z', unread: 0 };
const group = (o: Partial<{ id: string; name: string; preview: string; lastMessageAt: string | null; unread: number; archived: boolean }> = {}) => ({
  id: 'g1',
  name: 'Team Alpha',
  iconPath: null,
  archived: false,
  lastMessageAt: '2026-12-15T10:00:00Z' as string | null,
  preview: 'Nice work',
  unread: 0,
  ...o,
});

describe('chatTimeLabel', () => {
  it('shows the time today, Yesterday, then the date', () => {
    expect(chatTimeLabel('2026-12-16T09:05:00Z', NOW, TZ)).toBe('9:05 am');
    expect(chatTimeLabel('2026-12-15T23:59:00Z', NOW, TZ)).toBe('Yesterday');
    expect(chatTimeLabel('2026-12-10T08:00:00Z', NOW, TZ)).toBe('10 Dec');
    expect(chatTimeLabel('2025-12-10T08:00:00Z', NOW, TZ)).toBe('10 Dec 2025');
  });
  it('is empty without a time', () => expect(chatTimeLabel(null, NOW, TZ)).toBe(''));
});

describe('buildChatRows', () => {
  it('puts the coach and each group in one list, newest activity first', () => {
    const rows = buildChatRows({
      coach,
      groups: [group({ id: 'a', lastMessageAt: '2026-12-10T10:00:00Z' }), group({ id: 'b', lastMessageAt: '2026-12-16T12:00:00Z' })],
      now: NOW,
      timeZone: TZ,
    });
    expect(rows.map((r) => r.id)).toEqual(['b', 'coach', 'a']);
    expect(rows[1]).toMatchObject({ kind: 'coach', name: 'Dana Coach', preview: 'See you Monday', timeLabel: '9:30 am', href: '/coach/chat' });
    expect(rows[0]).toMatchObject({ kind: 'group', href: '/messages/group/b' });
  });
  it('sinks rows with no activity and gives them a neutral preview', () => {
    const rows = buildChatRows({
      coach: { ...coach, lastAt: null, lastBody: '' },
      groups: [group({ id: 'x', lastMessageAt: null, preview: '' }), group({ id: 'y' })],
      now: NOW,
      timeZone: TZ,
    });
    expect(rows.map((r) => r.id)).toEqual(['y', 'coach', 'x']);
    expect(rows[1].preview).toBe('No messages yet');
    expect(rows[1].timeLabel).toBe('');
  });
  it('shows an archived group as Archived, and no coach row without a coach thread', () => {
    const rows = buildChatRows({ coach: null, groups: [group({ archived: true })], now: NOW, timeZone: TZ });
    expect(rows[0].preview).toBe('Archived');
    expect(rows.some((r) => r.kind === 'coach')).toBe(false);
  });
  it('names a nameless coach "Your coach"', () => {
    const rows = buildChatRows({ coach: { ...coach, name: '' }, groups: [], now: NOW, timeZone: TZ });
    expect(rows[0].name).toBe('Your coach');
  });
});

describe('filters and counts', () => {
  const rows = buildChatRows({
    coach: { ...coach, unread: 2 },
    groups: [group({ id: 'a', unread: 5 }), group({ id: 'b', unread: 0 })],
    now: NOW,
    timeZone: TZ,
  });
  it('counts unread conversations and groups', () => {
    expect(filterCounts(rows)).toEqual({ unread: 2, groups: 2 });
  });
  it('Unread keeps rows with unread > 0; Groups keeps groups; All keeps all', () => {
    expect(filterRows(rows, 'all')).toHaveLength(3);
    expect(filterRows(rows, 'unread').map((r) => r.id).sort()).toEqual(['a', 'coach']);
    expect(filterRows(rows, 'groups').map((r) => r.kind)).toEqual(['group', 'group']);
  });
  it('has short neutral empty copy per filter', () => {
    expect(emptyCopy('all')).toBe('No chats yet.');
    expect(emptyCopy('unread')).toBe('You’re all caught up.');
    expect(emptyCopy('groups')).toBe('No group chats yet.');
  });
});

describe('search by name', () => {
  const rows = buildChatRows({
    coach,
    groups: [group({ id: 'a', name: 'Saturday Crew', unread: 2, preview: 'Dana: hi' }), group({ id: 'b', name: 'Runners' })],
    now: NOW,
    timeZone: TZ,
  });
  const names = (q: string) => searchRows(rows, q).map((r) => r.name).sort();

  it('matches chat and group names, ignoring case and outer spaces', () => {
    expect(names('  crew ')).toEqual(['Saturday Crew']);
    expect(names('dana')).toEqual(['Dana Coach']);
    expect(names('RUN')).toEqual(['Runners']);
  });
  it('keeps everything for an empty search and never looks at message text', () => {
    expect(searchRows(rows, '   ')).toHaveLength(3);
    expect(names('nice work')).toEqual([]);
  });
  it('works with the chips', () => {
    expect(searchRows(filterRows(rows, 'unread'), 'run')).toEqual([]);
    expect(searchRows(filterRows(rows, 'groups'), 'dana')).toEqual([]);
  });
  it('says No matches when a search finds nothing', () => {
    expect(emptyCopy('all', 'zzz')).toBe('No matches');
    expect(emptyCopy('unread', 'zzz')).toBe('No matches');
    expect(emptyCopy('unread', '  ')).toBe('You’re all caught up.');
  });
});

describe('chatRowLabel', () => {
  it('reads name, last message, time, then unread when there is some', () => {
    const [r] = buildChatRows({ coach: null, groups: [group({ lastMessageAt: '2026-12-16T09:00:00Z' })], now: NOW, timeZone: TZ });
    expect(chatRowLabel(r)).toBe('Team Alpha, Nice work, 9:00 am');
    const [u] = buildChatRows({ coach: null, groups: [group({ lastMessageAt: '2026-12-16T09:00:00Z', unread: 3 })], now: NOW, timeZone: TZ });
    expect(chatRowLabel(u)).toBe('Team Alpha, Nice work, 9:00 am, 3 unread');
  });
  it('shows 99+ on the badge but says the real count', () => {
    const [r] = buildChatRows({ coach: null, groups: [group({ unread: 120 })], now: NOW, timeZone: TZ });
    expect(r.unreadLabel).toBe('99+');
    expect(chatRowLabel(r)).toContain('120 unread');
  });
});

describe('coachChatInput', () => {
  it('takes the newest message, with Photo for a photo-only one', () => {
    const items = [
      { body: 'old', imagePaths: [], createdAt: '2026-12-01T10:00:00Z' },
      { body: '', imagePaths: ['p.jpg'], createdAt: '2026-12-02T10:00:00Z' },
    ];
    expect(coachChatInput(items, { name: 'Dana', avatarUrl: 'u' }, 4)).toEqual({ name: 'Dana', avatarUrl: 'u', lastBody: 'Photo', lastAt: '2026-12-02T10:00:00Z', unread: 4 });
  });
  it('a deleted last message says so, from my side (never the stored fallback words)', () => {
    const base = { body: 'This message was deleted', imagePaths: [], createdAt: '2026-12-03T10:00:00Z', removed: true };
    const older = { body: 'old', imagePaths: [], createdAt: '2026-12-01T10:00:00Z', senderId: 'coach' };
    expect(coachChatInput([older, { ...base, senderId: 'me' }], null, 0, 'me').lastBody).toBe('You deleted this message');
    expect(coachChatInput([older, { ...base, senderId: 'coach' }], null, 0, 'me').lastBody).toBe('This message was deleted');
    // The time stays the deleted message's own: the row keeps its place in the list.
    expect(coachChatInput([older, { ...base, senderId: 'coach' }], null, 0, 'me').lastAt).toBe('2026-12-03T10:00:00Z');
  });
  it('a message still on its way (no sender yet) is mine', () => {
    expect(coachChatInput([{ body: 'hi', imagePaths: [], createdAt: '2026-12-03T10:00:00Z' }], null, 0, 'me').lastBody).toBe('hi');
  });
  it('is empty without messages or a profile', () => {
    expect(coachChatInput([], null, 0)).toEqual({ name: '', avatarUrl: null, lastBody: '', lastAt: null, unread: 0 });
  });
});
