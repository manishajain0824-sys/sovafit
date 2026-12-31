import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Message } from '@caltracker/shared';
import { applyChanged, applyReactionRow, canActOn, ownReactionRow, undoOwnReaction, photoStillShown, withoutReactionsOf, createIconUrlCache, isNewLostSet, reactionsByMessage, replaceReactions, replaceThread, groupPreview, memberCountLabel, memberRows, senderName, toGroupMessage, isGroupAdmin, canRemoveOthers, senderPicturePath, type GroupMember } from './group-logic';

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

describe('edited and deleted messages (chat actions, display only)', () => {
  const row = { id: '1', sender_id: 'a', body: 'hi', image_paths: [], client_msg_id: 'c', created_at: '2026-12-26T10:00:00Z', deleted_at: null, images_expired_at: null, edited_at: null, deleted_by: null };
  it('a plain message is neither edited nor deleted', () => {
    expect(toGroupMessage(row)).toMatchObject({ editedAt: null, deletedAt: null, deleted: null, removed: false });
  });
  it('keeps when it was edited', () => {
    expect(toGroupMessage({ ...row, edited_at: '2026-12-26T10:05:00Z' })).toMatchObject({ editedAt: '2026-12-26T10:05:00Z', deleted: null });
  });
  it('tells a sender delete from a coach removal', () => {
    expect(toGroupMessage({ ...row, deleted_at: '2026-12-26T10:06:00Z', deleted_by: 'a' })).toMatchObject({ deleted: 'sender', removed: true, deletedAt: '2026-12-26T10:06:00Z' });
    expect(toGroupMessage({ ...row, deleted_at: '2026-12-26T10:06:00Z', deleted_by: 'coach1' })).toMatchObject({ deleted: 'coach', removed: true });
    expect(toGroupMessage({ ...row, deleted_at: '2026-12-26T10:06:00Z', deleted_by: null })).toMatchObject({ deleted: 'coach', removed: true });
  });
  it('reads a row without the new columns (a live event from an older database) as not edited', () => {
    const old = { id: '1', sender_id: 'a', body: 'hi', image_paths: [], client_msg_id: 'c', created_at: row.created_at, deleted_at: null, images_expired_at: null };
    expect(toGroupMessage(old)).toMatchObject({ editedAt: null, deleted: null });
  });
  it('the list preview says who deleted it, from my side', () => {
    expect(groupPreview({ body: '', imagePaths: [], deleted: 'sender', mine: true })).toBe('You deleted this message');
    expect(groupPreview({ body: '', imagePaths: [], deleted: 'sender', mine: false })).toBe('This message was deleted');
    expect(groupPreview({ body: '', imagePaths: [], deleted: 'coach', mine: false })).toBe('Message removed');
    expect(groupPreview({ body: 'hi', imagePaths: [], deleted: null, mine: false })).toBe('hi');
    expect(groupPreview({ body: '', imagePaths: ['x'], deleted: null, mine: true })).toBe('Photo');
  });
});

describe('replaceThread with edits and deletes (a slow read never undoes a newer change)', () => {
  const at = '2026-12-26T10:00:00Z';
  const m = (over: object) => ({ id: '1', senderId: 'a', body: 'old', imagePaths: [], clientMsgId: 'c', createdAt: at, editedAt: null, deletedAt: null, deleted: null, ...over });
  it('an edit that arrived live during the read wins over the older copy just read', () => {
    const out = replaceThread([m({})], [m({ body: 'new', editedAt: '2026-12-26T10:05:00Z' })]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ body: 'new' });
  });
  it('a newer copy just read wins over an older live event', () => {
    const out = replaceThread([m({ body: 'new', editedAt: '2026-12-26T10:05:00Z' })], [m({})]);
    expect(out[0]).toMatchObject({ body: 'new' });
  });
  it('a delete is never undone by an older copy, from either side', () => {
    const gone = m({ body: '', deletedAt: '2026-12-26T10:06:00Z', deleted: 'sender' });
    expect(replaceThread([m({ body: 'new', editedAt: '2026-12-26T10:05:00Z' })], [gone])[0]).toMatchObject({ deleted: 'sender' });
    expect(replaceThread([gone], [m({ body: 'new', editedAt: '2026-12-26T10:05:00Z' })])[0]).toMatchObject({ deleted: 'sender' });
  });
  it('still drops what the server no longer returns (a coach removal, a blocked member)', () => {
    expect(replaceThread([], []).length).toBe(0);
    expect(replaceThread([m({ id: '2' })], []).map((x) => x.id)).toEqual(['2']);
  });
});

describe('reactions under messages', () => {
  const r = (message_id: string, user_id: string, reaction: string | null, updated_at = '2026-12-26T10:00:00Z') => ({ message_id, user_id, reaction, updated_at });
  it('groups the rows by message and keeps a taken-off reaction as null', () => {
    const map = reactionsByMessage([r('m1', 'a', 'heart'), r('m1', 'b', null), r('m2', 'a', 'fire')]);
    expect(Object.keys(map).sort()).toEqual(['m1', 'm2']);
    expect(map.m1).toEqual([
      { userId: 'a', reaction: 'heart', updatedAt: '2026-12-26T10:00:00Z', name: '' },
      { userId: 'b', reaction: null, updatedAt: '2026-12-26T10:00:00Z', name: '' },
    ]);
  });
  it('reads an emoji this build does not know as no reaction', () => {
    expect(reactionsByMessage([r('m1', 'a', 'rocket')]).m1).toEqual([{ userId: 'a', reaction: null, updatedAt: '2026-12-26T10:00:00Z', name: '' }]);
  });
  it('a live change replaces that person\'s row, adds a new person, and never touches other messages', () => {
    const map = reactionsByMessage([r('m1', 'a', 'heart'), r('m2', 'a', 'fire')]);
    const next = applyReactionRow(map, r('m1', 'a', 'clap', '2026-12-26T10:01:00Z'));
    expect(next.m1?.map((x) => x.reaction)).toEqual(['clap']);
    expect(next.m2).toBe(map.m2);
    expect(map.m1?.[0]?.reaction).toBe('heart');
    expect(applyReactionRow(next, r('m3', 'b', 'party')).m3).toHaveLength(1);
  });
  it('an older live change than the one held is ignored', () => {
    const map = reactionsByMessage([r('m1', 'a', 'clap', '2026-12-26T10:05:00Z')]);
    expect(applyReactionRow(map, r('m1', 'a', 'heart', '2026-12-26T10:01:00Z')).m1?.[0]?.reaction).toBe('clap');
  });
  it('a fresh read replaces the messages it covers, keeps the others, and keeps newer live changes', () => {
    const held = reactionsByMessage([r('m1', 'a', 'heart'), r('old', 'a', 'fire')]);
    const out = replaceReactions(held, ['m1', 'm2'], [r('m2', 'b', 'muscle')], [r('m2', 'c', 'party', '2026-12-26T10:09:00Z'), r('m2', 'b', 'heart', '2026-12-26T09:00:00Z')]);
    expect(out.m1).toBeUndefined();
    expect(out.old).toEqual(held.old);
    expect(out.m2?.map((x) => `${x.userId}:${x.reaction}`)).toEqual(['b:muscle', 'c:party']);
  });
});

describe('a live change to a message already sent (edit, delete)', () => {
  const at = (n: number) => `2026-12-26T10:0${n}:00Z`;
  const m = (id: string, over: object = {}) => ({ id, senderId: 'a', body: 'old', imagePaths: [], clientMsgId: `c${id}`, createdAt: at(Number(id)), editedAt: null, deletedAt: null, deleted: null, ...over });
  it('changes the copy on screen', () => {
    const out = applyChanged([m('1'), m('2')], m('2', { body: 'new', editedAt: at(5) }));
    expect(out.map((x) => x.body)).toEqual(['old', 'new']);
  });
  it('never adds a message that is not on screen (an old one, earlier than the page shown)', () => {
    const list = [m('2'), m('3')];
    expect(applyChanged(list, m('1', { body: 'new', editedAt: at(5) }))).toBe(list);
  });
  it('an older change never undoes a newer one', () => {
    const list = [m('1', { body: '', deletedAt: at(6), deleted: 'sender' })];
    expect(applyChanged(list, m('1', { body: 'new', editedAt: at(5) }))[0]).toMatchObject({ deleted: 'sender' });
  });
  it('after a fresh read: applied to a message of the page or one that just arrived, dropped for any other', () => {
    const out = replaceThread([m('2')], [m('3')], [m('1', { body: 'x', editedAt: at(5) }), m('2', { body: 'new', editedAt: at(5) }), m('3', { body: 'new3', editedAt: at(6) })]);
    expect(out.map((x) => `${x.id}:${x.body}`)).toEqual(['2:new', '3:new3']);
  });
});

describe('a photo open full screen', () => {
  const m = (id: string, over: object = {}) => ({ id, senderId: 'a', body: '', imagePaths: ['p.jpg'], clientMsgId: `c${id}`, createdAt: '2026-12-26T10:00:00Z', ...over });
  it('stays while its message is in the thread', () => {
    expect(photoStillShown([m('1'), m('2')], '2')).toBe(true);
  });
  it('closes when the message was deleted or removed', () => {
    expect(photoStillShown([m('1'), m('2', { removed: true, deleted: 'sender', imagePaths: [] })], '2')).toBe(false);
  });
  it('closes when the message is gone from the thread (a coach removed it, I blocked its sender, I left)', () => {
    expect(photoStillShown([m('1')], '2')).toBe(false);
    expect(photoStillShown([], '2')).toBe(false);
  });
  it('the group screen keeps the message with the open photo, closes it by this rule, and drops a blocked person\'s reactions at once', () => {
    const screen = readFileSync(new URL('../app/(app)/messages/group/[groupId].tsx', import.meta.url), 'utf8');
    expect(screen).toContain('photoStillShown(messages, openPhoto.messageId)');
    expect(screen).toContain('setOpenPhoto({ url, messageId: stored.id })');
    expect(screen).toMatch(/thread\.dropReactionsOf\(senderId\);\s+thread\.refresh\(\);/);
  });
});

describe('reactions of someone I just blocked', () => {
  it('are taken out of every message; the others stay', () => {
    const map = reactionsByMessage([
      { message_id: 'm1', user_id: 'a', reaction: 'heart', updated_at: 't' },
      { message_id: 'm1', user_id: 'b', reaction: 'fire', updated_at: 't' },
      { message_id: 'm2', user_id: 'b', reaction: 'clap', updated_at: 't' },
    ]);
    const out = withoutReactionsOf(map, 'b');
    expect(out.m1?.map((r) => r.userId)).toEqual(['a']);
    expect(out.m2).toEqual([]);
    expect(map.m1).toHaveLength(2);
  });
});

describe('my own reaction, shown before the server answers', () => {
  const T = '2026-12-26T10:09:00.123456+00:00';
  const held = reactionsByMessage([
    { message_id: 'm1', user_id: 'me', reaction: 'heart', updated_at: T },
    { message_id: 'm1', user_id: 'sam', reaction: 'fire', updated_at: T },
  ]);

  it('replaces my row at once, and the server\'s own row still wins after it', () => {
    const tap = ownReactionRow(held, 'm1', 'me', 'fire');
    const shown = applyReactionRow(held, tap);
    expect(shown.m1?.find((r) => r.userId === 'me')?.reaction).toBe('fire');
    // The server stores it a moment after the row it replaces: never ignored as "older", whatever the phone's clock says.
    const stored = applyReactionRow(shown, { message_id: 'm1', user_id: 'me', reaction: 'fire', updated_at: '2026-12-26T10:09:01Z' });
    expect(stored.m1?.find((r) => r.userId === 'me')?.updatedAt).toBe('2026-12-26T10:09:01Z');
  });

  it('a first reaction is held with the oldest time there is, so anything real replaces it', () => {
    const tap = ownReactionRow(held, 'm2', 'me', 'clap');
    expect(tap.updated_at).toBe('1970-01-01T00:00:00.000Z');
    expect(applyReactionRow(held, tap).m2).toHaveLength(1);
  });

  it('taking mine off is a row with no reaction', () => {
    expect(ownReactionRow(held, 'm1', 'me', null).reaction).toBeNull();
  });

  it('a send that failed puts back what was there: my earlier reaction, or none', () => {
    const before = held.m1?.find((r) => r.userId === 'me') ?? null;
    const tap = ownReactionRow(held, 'm1', 'me', 'fire');
    expect(undoOwnReaction(applyReactionRow(held, tap), tap, before)).toEqual(held);
    const first = ownReactionRow(held, 'm2', 'me', 'clap');
    expect(undoOwnReaction(applyReactionRow(held, first), first, null).m2).toEqual([]);
    // Other people's rows are never touched.
    expect(undoOwnReaction(applyReactionRow(held, tap), tap, before).m1?.find((r) => r.userId === 'sam')?.reaction).toBe('fire');
  });

  it('a failed send leaves alone anything newer than the tap', () => {
    const tap = ownReactionRow(held, 'm1', 'me', 'fire');
    const newer = applyReactionRow(applyReactionRow(held, tap), { message_id: 'm1', user_id: 'me', reaction: 'party', updated_at: '2026-12-26T10:10:00Z' });
    expect(undoOwnReaction(newer, tap, null)).toBe(newer);
  });
});

describe('group admin rules', () => {
  const crew: GroupMember[] = [
    { userId: 'coach', name: 'Sam', role: 'coach' },
    { userId: 'adm', name: 'Priya', role: 'admin', avatarPath: 'adm/avatar.webp' },
    { userId: 'm1', name: 'Marco', role: 'client', avatarPath: 'm1/avatar.webp' },
    { userId: 'm2', name: 'Nina', role: 'client' },
  ];
  it('only an admin removes, and never a coach\'s or their own message', () => {
    expect(isGroupAdmin(crew, 'adm')).toBe(true);
    expect(isGroupAdmin(crew, 'm1')).toBe(false);
    expect(isGroupAdmin(crew, 'coach')).toBe(false);
    expect(canRemoveOthers(crew, 'm1', 'adm')).toBe(true);
    expect(canRemoveOthers(crew, 'coach', 'adm')).toBe(false);
    expect(canRemoveOthers(crew, 'adm', 'adm')).toBe(false);
    expect(canRemoveOthers(crew, 'm2', 'm1')).toBe(false);
  });
  it('marks admins in the member list', () => {
    const rows = memberRows(crew, 'm1', new Set(), true);
    expect(rows.filter((r) => r.isAdmin).map((r) => r.userId)).toEqual(['adm']);
  });
  it('sender pictures: the path, or initials when none, blocked, former, or at the largest text', () => {
    expect(senderPicturePath(crew, 'm1', 'adm', new Set(), false)).toBe('m1/avatar.webp');
    expect(senderPicturePath(crew, 'm2', 'adm', new Set(), false)).toBeNull();
    expect(senderPicturePath(crew, 'm1', 'adm', new Set(['m1']), false)).toBeNull();
    expect(senderPicturePath(crew, 'gone', 'adm', new Set(), false)).toBeNull();
    expect(senderPicturePath(crew, 'm1', 'adm', new Set(), true)).toBeNull();
  });
});
