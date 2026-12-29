import { describe, expect, it } from 'vitest';
import { badgeText, buildGroupRows, buildInbox, canSendDraft, filterInbox, previewOf, shownGroupUnread } from './model';

const ME = 'coach';

describe('previewOf', () => {
  it('shows the text on one line', () => {
    expect(previewOf('  hello\n\nthere  ', [])).toBe('hello there');
  });
  it('says Photo for a photo-only message', () => {
    expect(previewOf('', ['w/c/p.webp'])).toBe('📷 Photo');
    expect(previewOf('   ', ['w/c/p.webp'])).toBe('📷 Photo');
  });
  it('prefers the text when there are photos too', () => {
    expect(previewOf('look', ['w/c/p.webp'])).toBe('look');
  });
});

describe('buildInbox', () => {
  const clients = [
    { id: 'a', name: 'Zed' },
    { id: 'b', name: 'Amy' },
    { id: 'c', name: 'Bob' },
    { id: 'd', name: 'Cat' },
  ];
  const conversations = [
    { id: 'ca', clientId: 'a', lastMessageAt: '2026-11-05T10:00:00Z' },
    { id: 'cc', clientId: 'c', lastMessageAt: '2026-11-05T12:00:00Z' },
    { id: 'cd', clientId: 'd', lastMessageAt: null },
  ];
  const latest = new Map([
    ['ca', { body: 'hi coach', imagePaths: [], senderId: 'a' }],
    ['cc', { body: '', imagePaths: ['x'], senderId: ME }],
  ]);
  const recent = new Map([
    ['ca', [{ senderId: 'a', createdAt: '2026-11-05T10:00:00Z' }]],
    ['cc', [{ senderId: ME, createdAt: '2026-11-05T12:00:00Z' }]],
  ]);

  it('puts latest conversations first, then clients without messages by name', () => {
    const rows = buildInbox({ me: ME, clients, conversations, latest, recent, reads: new Map() });
    expect(rows.map((r) => r.clientId)).toEqual(['c', 'a', 'b', 'd']);
    expect(rows[0]).toMatchObject({ preview: '📷 Photo', lastFromMe: true, unread: 0 });
    expect(rows[1]).toMatchObject({ preview: 'hi coach', lastFromMe: false, unread: 1 });
    expect(rows[2]).toMatchObject({ conversationId: null, preview: '', unread: 0 });
  });

  it('stops counting a message once the coach has read past it', () => {
    const rows = buildInbox({ me: ME, clients, conversations, latest, recent, reads: new Map([['ca', '2026-11-05T11:00:00Z']]) });
    expect(rows.find((r) => r.clientId === 'a')!.unread).toBe(0);
  });

  it('says who deleted the latest message, with no "You: " in front, and does not count a deleted one', () => {
    const gone = new Map([
      ['ca', { body: 'This message was deleted', imagePaths: [], senderId: 'a', deleted: true }],
      ['cc', { body: 'This message was deleted', imagePaths: [], senderId: ME, deleted: true }],
    ]);
    const stamped = new Map([['ca', [{ senderId: 'a', createdAt: '2026-11-05T10:00:00Z', deletedAt: '2026-11-05T10:01:00Z' }]]]);
    const rows = buildInbox({ me: ME, clients, conversations, latest: gone, recent: stamped, reads: new Map() });
    expect(rows.find((r) => r.clientId === 'a')).toMatchObject({ preview: 'This message was deleted', lastFromMe: false, unread: 0 });
    expect(rows.find((r) => r.clientId === 'c')).toMatchObject({ preview: 'You deleted this message', lastFromMe: false });
  });

  it('uses an override count when given', () => {
    const rows = buildInbox({ me: ME, clients, conversations, latest, recent, reads: new Map(), unreadOverride: new Map([['ca', 7]]) });
    expect(rows.find((r) => r.clientId === 'a')!.unread).toBe(7);
  });
});

describe('filterInbox', () => {
  const rows = buildInbox({
    me: ME,
    clients: [{ id: 'a', name: 'Amy Park' }, { id: 'b', name: 'Bob Lee' }],
    conversations: [{ id: 'ca', clientId: 'a', lastMessageAt: '2026-11-05T10:00:00Z' }],
    latest: new Map([['ca', { body: 'hi', imagePaths: [], senderId: 'a' }]]),
    recent: new Map([['ca', [{ senderId: 'a', createdAt: '2026-11-05T10:00:00Z' }]]]),
    reads: new Map(),
  });
  it('filters by name, ignoring case', () => {
    expect(filterInbox(rows, { unreadOnly: false, query: ' bOb' }).map((r) => r.clientId)).toEqual(['b']);
  });
  it('filters to unread', () => {
    expect(filterInbox(rows, { unreadOnly: true, query: '' }).map((r) => r.clientId)).toEqual(['a']);
  });
  it('uses the shared smart search: typos, word order, accents', () => {
    const more = buildInbox({
      me: ME,
      clients: [{ id: 'm', name: 'Maya Patel' }, { id: 'j', name: 'José Álvarez' }, { id: 'k', name: 'Kristopher Long' }],
      conversations: [],
      latest: new Map(),
      recent: new Map(),
      reads: new Map(),
    });
    const ids = (query: string) => filterInbox(more, { unreadOnly: false, query }).map((r) => r.clientId);
    expect(ids('mya')).toEqual(['m']);
    expect(ids('patel maya')).toEqual(['m']);
    expect(ids('jose alv')).toEqual(['j']);
    expect(ids('christopher')).toEqual(['k']);
    expect(ids('zzz')).toEqual([]);
  });
});

describe('badgeText', () => {
  it('caps at 99+', () => {
    expect(badgeText(5)).toBe('5');
    expect(badgeText(100)).toBe('99+');
  });
});

describe('canSendDraft', () => {
  const start = 'About your Lunch today (12:15 pm): ';
  it('needs text or a photo', () => {
    expect(canSendDraft('  ', 0)).toBe(false);
    expect(canSendDraft('hi', 0)).toBe(true);
    expect(canSendDraft('', 1)).toBe(true);
  });
  it('refuses only the text the box was started with', () => {
    expect(canSendDraft(start, 0, start)).toBe(false);
    expect(canSendDraft(start.trim(), 0, start)).toBe(false);
    expect(canSendDraft(`${start}nice!`, 0, start)).toBe(true);
    expect(canSendDraft(start, 1, start)).toBe(true);
  });
});

describe('buildGroupRows', () => {
  const group = (id: string, name: string, lastMessageAt: string | null, archivedAt: string | null = null) => ({ id, name, lastMessageAt, archivedAt });
  it('lists live groups, latest message first, with preview, unread and who sent it', () => {
    const rows = buildGroupRows({
      me: 'coach',
      groups: [group('g1', 'Alpha', null), group('g2', 'Beta', '2026-11-05T10:00:00Z'), group('g3', 'Old', '2026-11-05T11:00:00Z', '2026-11-06T00:00:00Z')],
      latest: new Map([['g2', { body: 'hi  there', imagePaths: [], senderId: 'coach', deleted: null }]]),
      unread: new Map([['g2', 3]]),
    });
    expect(rows.map((r) => r.id)).toEqual(['g2', 'g1', 'g3']);
    expect(rows[0]).toMatchObject({ preview: 'hi there', lastFromMe: true, unread: 3, archived: false });
    expect(rows[2]).toMatchObject({ archived: true, unread: 0 });
  });
  it('says when the latest message was removed or deleted', () => {
    const preview = (senderId: string, deleted: 'sender' | 'coach') =>
      buildGroupRows({
        me: 'coach',
        groups: [group('g1', 'Alpha', '2026-11-05T10:00:00Z')],
        latest: new Map([['g1', { body: '', imagePaths: [], senderId, deleted }]]),
        unread: new Map(),
      })[0]!;
    expect(preview('x', 'coach').preview).toBe('Message removed');
    expect(preview('x', 'sender').preview).toBe('This message was deleted');
    // Your own deleted message: the line says "You", so the list adds no "You: " before it.
    expect(preview('coach', 'sender')).toMatchObject({ preview: 'You deleted this message', lastFromMe: false });
  });
});

describe('shownGroupUnread', () => {
  const g = { id: 'g1', unread: 3 };
  it('is 0 for the open group and for one opened since the list was read', () => {
    expect(shownGroupUnread(g, 'g1', new Set())).toBe(0);
    expect(shownGroupUnread(g, null, new Set(['g1']))).toBe(0);
  });
  it('is the count otherwise', () => {
    expect(shownGroupUnread(g, 'g2', new Set())).toBe(3);
  });
});
