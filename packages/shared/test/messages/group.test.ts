import { describe, expect, it } from 'vitest';
import {
  groupMemberLine, groupSenderLabel,
  BROADCAST_MAX_RECIPIENTS,
  broadcastAudienceProblem,
  broadcastSummary,
  groupNameProblem,
  groupIconPaths,
  groupPhotoPaths,
  groupRefusal,
  thumbPathOf, isMuted, muteUntil, sortGroups, unreadGroupTotal } from '../../src';

describe('groupPhotoPaths', () => {
  it('puts the sender in the path: workspace/group/sender/id', () => {
    const p = groupPhotoPaths('ws', 'g', 'me', 'p1');
    expect(p).toEqual({ full: 'ws/g/me/p1.webp', thumb: 'ws/g/me/p1-thumb.webp' });
    expect(thumbPathOf(p.full)).toBe(p.thumb);
  });
  it('keeps the jpg extension for both files', () => {
    expect(groupPhotoPaths('ws', 'g', 'me', 'p1', 'jpg').thumb).toBe('ws/g/me/p1-thumb.jpg');
  });
});

describe('groupNameProblem', () => {
  it('wants 1 to 60 characters that are not all spaces', () => {
    expect(groupNameProblem('  ')).toBe('group_name_invalid');
    expect(groupNameProblem('a'.repeat(61))).toBe('group_name_invalid');
    expect(groupNameProblem(' Squad ')).toBeNull();
  });
});

describe('broadcastAudienceProblem', () => {
  it('refuses nobody and more than the cap', () => {
    expect(broadcastAudienceProblem(0)).toBe('broadcast_no_recipients');
    expect(broadcastAudienceProblem(BROADCAST_MAX_RECIPIENTS)).toBeNull();
    expect(broadcastAudienceProblem(BROADCAST_MAX_RECIPIENTS + 1)).toBe('broadcast_too_many');
  });
});

describe('broadcastSummary', () => {
  it('says how many got it, and how many were skipped', () => {
    expect(broadcastSummary(1, 0)).toBe('Sent to 1 client.');
    expect(broadcastSummary(12, 2)).toBe('Sent to 12 clients. 2 skipped: paused, or no longer your client.');
  });
});

describe('groupRefusal', () => {
  it.each([
    [{ code: '54000', hint: 'group_full' }, 'group_full'],
    [{ code: '54000', hint: 'group_limit' }, 'group_limit'],
    [{ code: '22023', hint: 'bad_name' }, 'group_name_invalid'],
    [{ code: '22023', hint: 'not_a_client' }, 'group_not_client'],
    [{ code: '22023', hint: 'archived' }, 'group_archived'],
    [{ code: '22023', hint: 'no_recipients' }, 'broadcast_no_recipients'],
    [{ code: '54000', hint: 'too_many_recipients' }, 'broadcast_too_many'],
    [{ code: 'PT429', hint: 'broadcasts_per_day' }, 'broadcast_limit_reached'],
    [{ code: 'PT429', hint: 'deliveries_per_day' }, 'broadcast_deliveries_limit'],
  ])('%o is %s', (error, code) => {
    expect(groupRefusal(error)).toBe(code);
  });
  it('leaves everything else to the caller', () => {
    expect(groupRefusal({ code: '42501' })).toBeNull();
    expect(groupRefusal(null)).toBeNull();
  });
});

describe('mute', () => {
  const now = new Date('2026-12-14T10:00:00.000Z');
  it('turns a choice into the time the database takes', () => {
    expect(muteUntil('1h', now)).toBe('2026-12-14T11:00:00.000Z');
    expect(muteUntil('8h', now)).toBe('2026-12-14T18:00:00.000Z');
    expect(muteUntil('forever', now)).toBe('infinity');
    expect(muteUntil('off', now)).toBeNull();
  });
  it('knows when a group is muted', () => {
    expect(isMuted(null, now)).toBe(false);
    expect(isMuted('infinity', now)).toBe(true);
    expect(isMuted('2026-12-14T10:00:01+00:00', now)).toBe(true);
    expect(isMuted('2026-12-14T09:59:59+00:00', now)).toBe(false);
  });
});

describe('unreadGroupTotal', () => {
  it('adds the counts', () => {
    expect(unreadGroupTotal([{ unread: 2 }, { unread: 0 }, { unread: 5 }])).toBe(7);
    expect(unreadGroupTotal([])).toBe(0);
  });
});

describe('sortGroups', () => {
  it('puts the latest message first and empty groups last, by name', () => {
    const g = (id: string, lastMessageAt: string | null) => ({ id, name: id, lastMessageAt });
    expect(
      sortGroups([g('b', null), g('old', '2026-12-01T00:00:00Z'), g('a', null), g('new', '2026-12-02T00:00:00Z')]).map((x) => x.id),
    ).toEqual(['new', 'old', 'a', 'b']);
  });
});

describe('group icon', () => {
  it('builds the icon and thumbnail paths under the group folder', () => {
    expect(groupIconPaths('w', 'g', 'i')).toEqual({ full: 'w/g/i.webp', thumb: 'w/g/i-thumb.webp' });
    expect(groupIconPaths('w', 'g', 'i', 'jpg')).toEqual({ full: 'w/g/i.jpg', thumb: 'w/g/i-thumb.jpg' });
    expect(thumbPathOf('w/g/i.jpg')).toBe('w/g/i-thumb.jpg');
  });
  it('names the icon refusals', () => {
    expect(groupRefusal({ hint: 'bad_icon' })).toBe('group_icon_invalid');
    expect(groupRefusal({ hint: 'too_many_files' })).toBe('group_icon_limit');
  });
});

describe('groupMemberLine', () => {
  const members = [
    { userId: 'c', name: 'Sam Taylor', role: 'coach' as const },
    { userId: 'me', name: 'Cleo Park', role: 'client' as const },
    { userId: 'b', name: 'Ben Okafor', role: 'client' as const },
    { userId: 'a', name: 'Ana Ruiz', role: 'client' as const },
  ];
  it('first names: clients A to Z, then the coach, then You', () => {
    expect(groupMemberLine(members, 'me')).toBe('Ana, Ben, Coach Sam, You');
  });
  it('the coach reading it is You; a coach already named Coach is not doubled; blank names are left out', () => {
    expect(groupMemberLine(members, 'c')).toBe('Ana, Ben, Cleo, You');
    expect(groupMemberLine([{ userId: 'x', name: 'Coach Sam', role: 'coach' }, { userId: 'y', name: ' ', role: 'client' }], 'me')).toBe('Coach Sam');
    expect(groupMemberLine([], 'me')).toBe('');
  });
});

describe('groupSenderLabel', () => {
  it('names the coach as the header does, once', () => {
    expect(groupSenderLabel({ name: 'Sam', role: 'coach' })).toBe('Coach Sam');
    expect(groupSenderLabel({ name: 'Coach Sam', role: 'coach' })).toBe('Coach Sam');
  });
  it('uses the coach\'s first name only', () => {
    expect(groupSenderLabel({ name: 'Sam Taylor', role: 'coach' })).toBe('Coach Sam');
    expect(groupSenderLabel({ name: '  Coach Sam Taylor ', role: 'coach' })).toBe('Coach Sam');
    expect(groupSenderLabel({ name: '   ', role: 'coach' })).toBe('');
  });
  it('leaves everyone else, and a missing name, as they are', () => {
    expect(groupSenderLabel({ name: 'Ana Ruiz', role: 'client' })).toBe('Ana Ruiz');
    expect(groupSenderLabel({ name: '', role: 'coach' })).toBe('');
  });
});

describe('admins in a group', () => {
  it('the header line counts an admin like a member', () => {
    const members = [
      { userId: 'a', name: 'Priya Shah', role: 'admin' as const },
      { userId: 'b', name: 'Marco', role: 'client' as const },
      { userId: 'c', name: 'Sam Lee', role: 'coach' as const },
    ];
    expect(groupMemberLine(members, 'b')).toBe('Priya, Coach Sam, You');
  });
});
