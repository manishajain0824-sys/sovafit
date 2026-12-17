import { describe, expect, it } from 'vitest';
import type { Message } from '@caltracker/shared';
import { canActOn, createIconUrlCache, isNewLostSet, replaceThread, groupPreview, memberCountLabel, memberRows, senderName, toGroupMessage, type GroupMember } from './group-logic';

const msg = (id: string, at: string, over: Partial<Message> = {}): Message => ({
  id, senderId: 'a', body: id, imagePaths: [], clientMsgId: `c-${id}`, createdAt: at, ...over,
});
const members: GroupMember[] = [
  { userId: 'coach', name: 'Luca', role: 'coach' },
  { userId: 'a', name: 'Ann', role: 'client' },
];

describe('toGroupMessage', () => {
  const row = { id: '1', sender_id: 'a', body: '', image_paths: [], client_msg_id: 'c', created_at: 't', deleted_at: null, images_expired_at: null };
  it('marks removed and expired photos', () => {
    expect(toGroupMessage(row)).toMatchObject({ id: '1', senderId: 'a', removed: false, expired: false });
    expect(toGroupMessage({ ...row, deleted_at: 't', images_expired_at: 't' })).toMatchObject({ removed: true, expired: true });
  });
});

describe('replaceThread', () => {
  it('drops a message the server no longer returns (a removal sends no Realtime event)', () => {
    const old = [msg('1', '2026-12-01T10:00:00Z'), msg('2', '2026-12-01T10:01:00Z')];
    expect(replaceThread(old.slice(0, 1), []).map((m) => m.id)).toEqual(['1']);
  });
  it('keeps messages that arrived while the page was being read, in time order', () => {
    const fetched = [msg('1', '2026-12-01T10:00:00Z')];
    const arrived = [msg('2', '2026-12-01T10:01:00Z'), msg('1', '2026-12-01T10:00:00Z')];
    expect(replaceThread(fetched, arrived).map((m) => m.id)).toEqual(['1', '2']);
  });
});

describe('senderName', () => {
  it('uses the member list, else says who is gone', () => {
    expect(senderName(members, 'coach')).toBe('Luca');
    expect(senderName(members, 'zzz')).toBe('Former member');
  });
});

describe('canActOn (long press)', () => {
  it('offers report and block on another client, report only on a coach, nothing on my own', () => {
    expect(canActOn(members, 'a', 'me')).toEqual({ report: true, block: true });
    expect(canActOn(members, 'coach', 'me')).toEqual({ report: true, block: false });
    expect(canActOn(members, 'me', 'me')).toEqual({ report: false, block: false });
    expect(canActOn(members, 'gone', 'me')).toEqual({ report: true, block: true });
  });
});

describe('groupPreview', () => {
  it('previews text, photos and removed messages', () => {
    expect(groupPreview({ body: 'hi', imagePaths: [], removed: false })).toBe('hi');
    expect(groupPreview({ body: '', imagePaths: ['x'], removed: false })).toBe('Photo');
    expect(groupPreview({ body: '', imagePaths: [], removed: true })).toBe('Message removed');
  });
});

describe('isNewLostSet (photos that will not sign)', () => {
  it('asks for one reload per set of paths, in any order', () => {
    const seen = new Set<string>();
    expect(isNewLostSet(seen, ['b', 'a'])).toBe(true);
    expect(isNewLostSet(seen, ['a', 'b'])).toBe(false);
    expect(isNewLostSet(seen, ['a', 'b', 'c'])).toBe(true);
  });
});

describe('createIconUrlCache', () => {
  it('keeps a signed link until it is near expiry, then asks again', () => {
    const cache = createIconUrlCache(8 * 60_000);
    expect(cache.get('w/g/i-thumb.webp', 0)).toBeUndefined();
    cache.set('w/g/i-thumb.webp', 'https://x/1', 0);
    expect(cache.get('w/g/i-thumb.webp', 7 * 60_000)).toBe('https://x/1');
    expect(cache.get('w/g/i-thumb.webp', 8 * 60_000 + 1)).toBeUndefined();
  });
  it('forgets a link when told it cannot load', () => {
    const cache = createIconUrlCache(1000);
    cache.set('p', 'u', 0);
    cache.drop('p');
    expect(cache.get('p', 1)).toBeUndefined();
  });
});

describe('group info screen', () => {
  const people: GroupMember[] = [
    { userId: 'coach', name: 'Luis', role: 'coach', avatarPath: 'u/coach.jpg' },
    { userId: 'me', name: 'Sam', role: 'client' },
    { userId: 'v', name: 'Vaishali', role: 'client', avatarPath: null },
  ];

  it('counts members in plain words', () => {
    expect(memberCountLabel(1)).toBe('1 member');
    expect(memberCountLabel(3)).toBe('3 members');
  });

  it('shows me as "You" but opens my card under my own name, and tags the coach', () => {
    const rows = memberRows(people, 'me', new Set(), true);
    expect(rows.map((r) => r.label)).toEqual(['Luis', 'You', 'Vaishali']);
    expect(rows[1]).toMatchObject({ name: 'Sam', self: true, opensCard: true });
    expect(rows[0]).toMatchObject({ isCoach: true, avatarPath: 'u/coach.jpg', opensCard: true });
    expect(rows[2]).toMatchObject({ isCoach: false, avatarPath: null });
  });

  it('gives no photo path for someone I blocked, but keeps my own', () => {
    const rows = memberRows(people, 'me', new Set(['coach', 'me']), true);
    expect(rows.find((r) => r.userId === 'coach')?.avatarPath).toBeNull();
    expect(rows.find((r) => r.self)?.avatarPath).toBe(people.find((p) => p.userId === 'me')?.avatarPath ?? null);
  });

  it('opens no card for someone I blocked, or when I am not in the community', () => {
    expect(memberRows(people, 'me', new Set(['v']), true).map((r) => r.opensCard)).toEqual([true, true, false]);
    expect(memberRows(people, 'me', new Set(), false).some((r) => r.opensCard)).toBe(false);
  });
});
