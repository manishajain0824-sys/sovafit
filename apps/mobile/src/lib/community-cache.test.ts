import { describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
let signedIn: string | null = 'u1';
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)),
    multiRemove: (ks: string[]) => Promise.resolve(void ks.forEach((k) => store.delete(k))),
  },
}));
vi.mock('./me', () => ({ isSignedInAs: (id: string) => signedIn === id }));

import type { FeedPost } from './community-api';
import { cacheCommunity, cacheFeed, communityFeedKey, communityStateKey, parseCachedCommunity, parseCachedFeed, serializeCommunity, serializeFeed } from './community-cache';

const community = { id: 'c1', workspaceId: 'ws1', name: 'Community' };
const post: FeedPost = {
  id: 'p1',
  authorId: 'u2',
  authorName: 'Ana',
  authorAvatarPath: null,
  body: 'Hello',
  card: null,
  createdAt: '2026-11-29T10:00:00Z',
  pinnedAt: null,
  pinnedBy: null,
  images: [{ id: 'i1', path: 'c1/p1/a.webp', thumbPath: 'c1/p1/a-thumb.webp', width: 800, height: 600 }],
  reactions: [],
  commentCount: 1,
  recentComments: [{ id: 'm1', authorId: 'u3', authorName: 'Bo', authorAvatarPath: 'u3/avatar.webp', body: 'Hi', createdAt: '2026-11-29T10:05:00Z' }],
};

describe('Community state saved on the phone (build 18)', () => {
  it('round-trips for the same coach, with its coaches and blocked people', () => {
    const raw = serializeCommunity('ws1', { community, coaches: new Set(['k1']), blocked: new Set(['b1']) });
    expect(parseCachedCommunity(raw, 'ws1')).toEqual({ community, coaches: new Set(['k1']), blocked: new Set(['b1']) });
  });

  it('another coach’s copy, unreadable or other-shaped values count as none', () => {
    const raw = serializeCommunity('ws1', { community, coaches: new Set(), blocked: new Set() });
    expect(parseCachedCommunity(raw, 'ws2')).toBeNull();
    expect(parseCachedCommunity(null, 'ws1')).toBeNull();
    expect(parseCachedCommunity('{', 'ws1')).toBeNull();
    expect(parseCachedCommunity(JSON.stringify({ v: 1, workspaceId: 'ws1', community: { id: 3 } }), 'ws1')).toBeNull();
    expect(parseCachedCommunity(JSON.stringify({ v: 9, workspaceId: 'ws1', community }), 'ws1')).toBeNull();
  });

  it('is saved per user under the Today prefix (forgotten on Sign out)', () => {
    expect(communityStateKey('u1')).toBe('caltracker.today.community.u1');
    expect(communityFeedKey('u1')).toBe('caltracker.today.feed.u1');
  });
});

describe('the feed saved on the phone (shown first, then refreshed)', () => {
  it('round-trips the posts of the same community only', () => {
    const raw = serializeFeed('c1', [post]);
    expect(parseCachedFeed(raw, 'c1')).toEqual([post]);
    expect(parseCachedFeed(raw, 'c2')).toBeNull();
  });

  it('drops a post it can’t read, never shows it half', () => {
    const bad = [{ ...post, id: 'p2', images: [{ id: 'i' }] }, { ...post, id: 'p3', recentComments: 'x' }, { id: 'p4' }, null];
    const raw = JSON.stringify({ v: 1, communityId: 'c1', posts: [post, ...bad] });
    expect(parseCachedFeed(raw, 'c1')).toEqual([post]);
  });

  it('unreadable values count as none', () => {
    expect(parseCachedFeed(null, 'c1')).toBeNull();
    expect(parseCachedFeed('nope', 'c1')).toBeNull();
    expect(parseCachedFeed(JSON.stringify({ v: 1, communityId: 'c1', posts: {} }), 'c1')).toBeNull();
  });
});

describe('saving only for the account still signed in (review M3)', () => {
  it('saves for the signed-in user; nothing after Sign out or a switch', async () => {
    store.clear();
    signedIn = 'u1';
    await cacheCommunity('u1', 'ws1', { community, coaches: new Set(), blocked: new Set() });
    await cacheFeed('u1', 'c1', [post]);
    expect(store.size).toBe(2);
    store.clear();
    signedIn = 'u2';
    await cacheCommunity('u1', 'ws1', { community, coaches: new Set(), blocked: new Set() });
    await cacheFeed('u1', 'c1', [post]);
    signedIn = null;
    await cacheFeed('u1', 'c1', [post]);
    expect(store.size).toBe(0);
  });
});
