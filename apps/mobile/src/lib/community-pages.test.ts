import { describe, expect, it } from 'vitest';
import type { FeedPost, PreviewComment } from './community-api';
import { allPosts, checkFrom, cursorOf, firstPage, headLimit, hideBlocked, isOlder, needsTopUp, olderFrom, PAGE_SIZE, refreshed, savedCopy, stalePreviews, withOlder, withPost, withTail, type StillThere } from './community-pages';

/** Post n: a bigger n is newer. `at` overrides the time (several posts at one time). */
const post = (n: number, over: Partial<FeedPost> = {}): FeedPost => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  authorId: 'a1',
  authorName: 'Ana',
  authorAvatarPath: null,
  body: `post ${n}`,
  card: null,
  createdAt: `2026-12-${String(1 + Math.floor(n / 1000)).padStart(2, '0')}T10:${String(Math.floor((n % 1000) / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}+00:00`,
  pinnedAt: null,
  pinnedBy: null,
  images: [],
  reactions: [],
  commentCount: 0,
  recentComments: [],
  ...over,
});
/** Posts hi..lo, newest first (the server's order). */
const range = (hi: number, lo: number) => Array.from({ length: hi - lo + 1 }, (_, i) => post(hi - i));
const ids = (rows: readonly FeedPost[]) => rows.map((p) => Number(p.id.slice(-12)));

describe('isOlder: the order the server pages by', () => {
  const c = { createdAt: '2026-12-24T10:00:00.5+00:00', id: '00000000-0000-4000-8000-000000000005' };
  it('an earlier time is older', () => {
    expect(isOlder({ createdAt: '2026-12-24T09:59:59.999999+00:00', id: 'f' }, c)).toBe(true);
    expect(isOlder({ createdAt: '2026-12-24T10:00:01+00:00', id: '0' }, c)).toBe(false);
  });
  it('at the same time the smaller id is older, and a post is not older than itself', () => {
    expect(isOlder({ createdAt: c.createdAt, id: '00000000-0000-4000-8000-000000000004' }, c)).toBe(true);
    expect(isOlder({ createdAt: c.createdAt, id: '00000000-0000-4000-8000-000000000006' }, c)).toBe(false);
    expect(isOlder(c, c)).toBe(false);
  });
  it('stamps with fewer decimals compare correctly (the server drops trailing zeros)', () => {
    expect(isOlder({ createdAt: '2026-12-24T10:00:00+00:00', id: 'f' }, c)).toBe(true);
    expect(isOlder({ createdAt: '2026-12-24T10:00:00.49+00:00', id: 'f' }, c)).toBe(true);
    expect(isOlder({ createdAt: '2026-12-24T10:00:00.500001+00:00', id: '0' }, c)).toBe(false);
    expect(isOlder({ createdAt: '2026-12-24T10:00:00.51+00:00', id: '0' }, c)).toBe(false);
  });
});

describe('the first page', () => {
  it('20 posts and one extra row: 20 shown, more to come', () => {
    const s = firstPage([], range(50, 30));
    expect(s.span).toHaveLength(PAGE_SIZE);
    expect(ids(s.span)).toEqual(ids(range(50, 31)));
    expect(s.more).toBe(true);
    expect(cursorOf(s.span)).toEqual({ createdAt: post(31).createdAt, id: post(31).id });
  });
  it('exactly 20 posts: all shown, nothing more to load', () => {
    const s = firstPage([], range(20, 1));
    expect(s.span).toHaveLength(20);
    expect(s.more).toBe(false);
    expect(olderFrom(s, null)).toBeNull();
  });
  it('fewer than 20 posts, and none at all', () => {
    expect(firstPage([], range(7, 1))).toMatchObject({ more: false });
    expect(firstPage([], range(7, 1)).span).toHaveLength(7);
    expect(firstPage([], [])).toEqual({ pinned: [], span: [], more: false, tail: null });
  });
  it('an old pinned post shows once, also when it is on the page too', () => {
    const old = post(2, { pinnedAt: '2026-12-20T00:00:00+00:00' });
    const onPage = post(48, { pinnedAt: '2026-12-21T00:00:00+00:00' });
    const s = firstPage([old, onPage], [post(50), post(49), onPage, ...range(47, 30)]);
    const all = allPosts(s, null);
    expect(all).toHaveLength(21);
    expect(all.filter((p) => p.id === onPage.id)).toHaveLength(1);
    expect(all.some((p) => p.id === old.id)).toBe(true);
  });
});

describe('the next pages', () => {
  it('start after the last loaded post and never repeat one', () => {
    let s = firstPage([], range(50, 30));
    expect(olderFrom(s, null)).toEqual({ before: cursorOf([post(31)]), tail: false });
    s = withOlder(s, range(30, 10));
    expect(ids(s.span)).toEqual(ids(range(50, 11)));
    expect(s.more).toBe(true);
    // The same page arriving twice (a double request) adds nothing.
    const again = withOlder(s, range(30, 10));
    expect(ids(again.span)).toEqual(ids(range(50, 11)));
    s = withOlder(s, range(10, 1));
    expect(ids(s.span)).toEqual(ids(range(50, 1)));
    expect(s.more).toBe(false);
    expect(olderFrom(s, null)).toBeNull();
  });
  it('several posts at the same time: the cursor carries the id, so the page break can fall between them', () => {
    const at = '2026-12-24T10:00:00+00:00';
    const same = [5, 4, 3, 2, 1].map((n) => post(n, { createdAt: at }));
    const s = firstPage([], same, 2);
    expect(ids(s.span)).toEqual([5, 4]);
    expect(olderFrom(s, null)?.before).toEqual({ createdAt: at, id: post(4).id });
    expect(same.filter((p) => isOlder(p, olderFrom(s, null)!.before!)).map((p) => p.id)).toEqual([post(3).id, post(2).id, post(1).id]);
  });
  it('a post deleted between pages leaves no hole and no repeat', () => {
    let s = firstPage([], range(50, 30));
    // 31 (the cursor's post) and 29 were deleted meanwhile: the server sends what is after the cursor's place.
    s = withOlder(s, [post(30), ...range(28, 9)]);
    expect(ids(s.span)).toEqual([...ids(range(50, 31)), 30, ...ids(range(28, 10))]);
  });
});

describe('a reload while older pages are loaded', () => {
  const loaded = () => withOlder(firstPage([], range(50, 30)), range(30, 10)); // 50..11

  it('a new post joins the top; older pages and the place to go on from stay', () => {
    const s = refreshed(loaded(), [], range(52, 12), 40);
    expect(ids(s.span)).toEqual(ids(range(52, 11)));
    expect(olderFrom(s, null)?.before).toEqual(cursorOf([post(11)]));
    expect(s.more).toBe(true);
  });
  it('a post deleted inside the reloaded part goes away', () => {
    const rows = range(50, 9).filter((p) => p.id !== post(40).id);
    const s = refreshed(loaded(), [], rows, 40);
    expect(ids(s.span)).not.toContain(40);
    expect(s.span).toHaveLength(40);
    expect(ids(s.span)[39]).toBe(10);
    expect(s.more).toBe(true);
  });
  it('fresh copies replace the loaded ones', () => {
    const rows = range(50, 10).map((p) => (p.id === post(45).id ? { ...p, commentCount: 9 } : p));
    expect(refreshed(loaded(), [], rows, 40).span.find((p) => p.id === post(45).id)?.commentCount).toBe(9);
  });
  it('more new posts than the reload covers: the feed starts again from the newest, with no hole', () => {
    const s = refreshed(loaded(), [], range(120, 80), 40);
    expect(ids(s.span)).toEqual(ids(range(120, 81)));
    expect(s.more).toBe(true);
    expect(s.tail).toBeNull();
  });
  it('a reload of the top keeps the pages below it', () => {
    let s = firstPage([], range(200, 180));
    for (let hi = 180; hi > 100; hi -= 20) s = withOlder(s, range(hi, hi - 20));
    expect(s.span).toHaveLength(100);
    const fresh = refreshed(s, [], range(201, 141), 60);
    expect(ids(fresh.span)).toEqual(ids(range(201, 101)));
    expect(fresh.more).toBe(true);
  });
  it('the still-there check takes a deleted post out of the pages below the reloaded part', () => {
    let s = firstPage([], range(200, 180));
    for (let hi = 180; hi > 100; hi -= 20) s = withOlder(s, range(hi, hi - 20));
    const alive = new Set(range(200, 101).filter((p) => p.id !== post(110).id).map((p) => p.id));
    const fresh = refreshed(s, [], range(200, 140), 60, { ids: alive, to: cursorOf([post(101)])! });
    expect(ids(fresh.span)).not.toContain(110);
    expect(fresh.span).toHaveLength(99);
  });
  it('a post below what the check read is left alone', () => {
    let s = firstPage([], range(200, 180));
    for (let hi = 180; hi > 100; hi -= 20) s = withOlder(s, range(hi, hi - 20));
    const fresh = refreshed(s, [], range(200, 140), 60, { ids: new Set(range(200, 120).map((p) => p.id)), to: cursorOf([post(120)])! });
    expect(ids(fresh.span)).toEqual(ids(range(200, 101)));
  });
  it('everything fits in the reload: that is the whole feed', () => {
    const s = refreshed(loaded(), [], range(50, 45), 40);
    expect(ids(s.span)).toEqual(ids(range(50, 45)));
    expect(s.more).toBe(false);
  });
  it('the first read of all is a first page', () => {
    expect(refreshed(null, [], range(50, 30), 20)).toEqual(firstPage([], range(50, 30)));
  });
  it('pinned posts are the fresh ones: an unpinned post leaves the top', () => {
    const pin = post(3, { pinnedAt: '2026-12-20T00:00:00+00:00' });
    const s = firstPage([pin], range(50, 30));
    expect(allPosts(refreshed(s, [], range(50, 30), 20), null).some((p) => p.id === pin.id)).toBe(false);
  });
  it('reads again as many posts as are loaded, 20 at least and 60 at most', () => {
    expect(headLimit(null)).toBe(20);
    expect(headLimit(firstPage([], range(5, 1)))).toBe(20);
    expect(headLimit(loaded())).toBe(40);
    let s = loaded();
    s = withOlder(s, range(10, -30));
    expect(headLimit(s)).toBe(60);
  });
  it('asks for the still-there check only when the reload does not cover everything loaded', () => {
    expect(checkFrom(null, null, 20)).toBeNull();
    expect(checkFrom(loaded(), null, 40)).toBeNull();
    expect(checkFrom(loaded(), null, 20)).toEqual(cursorOf([post(11)]));
  });
});

describe('a filter reads its own older pages', () => {
  const KEY = 'wins';
  const win = (n: number) => post(n, { card: { kind: 'workout' } as unknown as FeedPost['card'] });

  it('starts after the loaded posts, then after its own last one', () => {
    let s = firstPage([], range(50, 30));
    expect(olderFrom(s, KEY)).toEqual({ before: cursorOf([post(31)]), tail: true });
    s = withTail(s, KEY, [win(25), win(12), win(3)], 2);
    expect(ids(s.tail!.posts)).toEqual([25, 12]);
    expect(olderFrom(s, KEY)).toEqual({ before: cursorOf([win(12)]), tail: true });
    s = withTail(s, KEY, [win(3)], 2);
    expect(ids(s.tail!.posts)).toEqual([25, 12, 3]);
    expect(olderFrom(s, KEY)).toBeNull();
    // Without the filter the feed goes on from its own last post, and the filter's posts are not part of it.
    expect(olderFrom(s, null)).toEqual({ before: cursorOf([post(31)]), tail: false });
    expect(allPosts(s, null)).toHaveLength(20);
    expect(allPosts(s, KEY)).toHaveLength(23);
  });
  it('another filter starts its own list', () => {
    let s = withTail(firstPage([], range(50, 30)), KEY, [win(25)], 2);
    expect(olderFrom(s, 'coach:a')).toEqual({ before: cursorOf([post(31)]), tail: true });
    s = withTail(s, 'coach:a', [post(20)], 2);
    expect(s.tail).toMatchObject({ key: 'coach:a' });
    expect(ids(s.tail!.posts)).toEqual([20]);
  });
  it('nothing more to read when the whole feed is loaded', () => {
    expect(olderFrom(firstPage([], range(9, 1)), KEY)).toBeNull();
  });
  it('a reload keeps the filter’s posts, checks them, and asks the check to reach them', () => {
    let s = withTail(firstPage([], range(50, 30)), KEY, [win(25), win(12)], 5);
    expect(checkFrom(s, KEY, 20)).toEqual(cursorOf([win(12)]));
    expect(checkFrom(s, null, 20)).toBeNull();
    const alive = new Set([...range(51, 13).map((p) => p.id), win(12).id].filter((id) => id !== win(25).id));
    s = refreshed(s, [], range(51, 31), 20, { ids: alive, to: cursorOf([win(12)])! });
    expect(ids(s.tail!.posts)).toEqual([12]);
  });
});

describe('one post read again', () => {
  it('is replaced in place', () => {
    const s = withPost(firstPage([], range(50, 30)), post(40).id, { ...post(40), commentCount: 3 });
    expect(s.span).toHaveLength(20);
    expect(s.span[10]).toMatchObject({ id: post(40).id, commentCount: 3 });
  });
  it('is taken out everywhere when it is gone', () => {
    const pin = post(40, { pinnedAt: '2026-12-20T00:00:00+00:00' });
    let s = firstPage([pin], [...range(50, 41), pin, ...range(39, 30)]);
    s = withTail(s, 'wins', [post(5)], 5);
    s = withPost(s, pin.id, null);
    expect(allPosts(s, 'wins').some((p) => p.id === pin.id)).toBe(false);
    expect(withPost(s, post(5).id, null).tail?.posts).toEqual([]);
  });
  it('pinned now: joins the pinned posts; unpinned now: leaves them', () => {
    const s = firstPage([], range(50, 30));
    const pinned = withPost(s, post(45).id, post(45, { pinnedAt: '2026-12-24T12:00:00+00:00' }));
    expect(pinned.pinned.map((p) => p.id)).toEqual([post(45).id]);
    expect(withPost(pinned, post(45).id, post(45)).pinned).toEqual([]);
  });
  it('a post that is not loaded is not added to the pages', () => {
    const s = withPost(firstPage([], range(50, 30)), post(2).id, post(2));
    expect(allPosts(s, null)).toHaveLength(20);
  });
});

describe('the saved copy and reading on', () => {
  it('keeps the pinned posts and the first page only', () => {
    const pin = post(2, { pinnedAt: '2026-12-20T00:00:00+00:00' });
    let s = firstPage([pin], range(50, 30));
    s = withTail(withOlder(s, range(30, 10)), 'wins', [post(5)], 5);
    const saved = savedCopy(s);
    expect(saved).toHaveLength(21);
    expect(ids(saved).filter((n) => n < 31)).toEqual([2]);
  });
  it('reads on by itself only when idle and under one page is on screen', () => {
    expect(needsTopUp({ shown: 3, older: 'idle' })).toBe(true);
    expect(needsTopUp({ shown: 20, older: 'idle' })).toBe(false);
    expect(needsTopUp({ shown: 3, older: 'loading' })).toBe(false);
    expect(needsTopUp({ shown: 3, older: 'failed' })).toBe(false);
    expect(needsTopUp({ shown: 0, older: 'end' })).toBe(false);
  });
});

const comment = (id: string, authorId = 'a2'): PreviewComment => ({ id, authorId, authorName: 'Bo', authorAvatarPath: null, body: `comment ${id}`, createdAt: '2026-12-01T00:00:00+00:00' });

describe('a reload and the posts below the ones read again', () => {
  const PIN = '2026-12-20T00:00:00+00:00';
  // 50..11 loaded; a reload of 20 reads 50..31 again and keeps 30..11.
  const loaded = (deep: FeedPost, pinned: FeedPost[] = []) => {
    const s = withOlder(firstPage(pinned, range(50, 30)), range(30, 10));
    return { ...s, span: s.span.map((p) => (p.id === deep.id ? deep : p)) };
  };
  const all = (s: { span: FeedPost[] }): StillThere => ({ ids: new Set(s.span.map((p) => p.id)), to: cursorOf(s.span)! });

  it('a post unpinned meanwhile is no longer pinned further down, or in a filter’s older posts', () => {
    const deep = post(20, { pinnedAt: PIN, pinnedBy: 'coach' });
    const inTail = post(5, { pinnedAt: PIN, pinnedBy: 'coach' });
    const before = { ...loaded(deep, [deep, inTail]), tail: { key: 'wins', posts: [inTail], more: false } };
    const s = refreshed(before, [], range(50, 30), 20);
    expect(ids(s.span)).toEqual(ids(range(50, 11)));
    expect(allPosts(s, 'wins').filter((p) => p.pinnedAt !== null || p.pinnedBy !== null)).toEqual([]);
    expect(allPosts(s, 'wins').map((p) => p.id)).toContain(inTail.id);
  });
  it('a post that is still pinned stays pinned, and the other kept posts are the same objects', () => {
    const deep = post(20, { pinnedAt: PIN, pinnedBy: 'coach' });
    const before = loaded(deep, [deep]);
    const s = refreshed(before, [deep], range(50, 30), 20);
    expect(allPosts(s, null).find((p) => p.id === deep.id)?.pinnedAt).toBe(PIN);
    expect(s.span.find((p) => p.id === post(15).id)).toBe(before.span.find((p) => p.id === post(15).id));
  });

  it('a comment the server no longer lists leaves the preview at once, and its post is named for a fresh read', () => {
    const deep = post(15, { recentComments: [comment('c2'), comment('c1')], commentCount: 2 });
    const before = loaded(deep);
    const still: StillThere = { ...all(before), comments: new Map([[deep.id, ['c2']]]) };
    expect(stalePreviews(before, range(50, 30), still)).toEqual([deep.id]);
    const s = refreshed(before, [], range(50, 30), 20, still);
    expect(s.span.find((p) => p.id === deep.id)?.recentComments.map((c) => c.id)).toEqual(['c2']);
  });
  it('also in a filter’s older posts; a post read again in full, an unchanged one and one past the check are left alone', () => {
    const top = post(45, { recentComments: [comment('t1')] });
    const same = post(15, { recentComments: [comment('c1')] });
    const past = post(11, { recentComments: [comment('p1')] });
    const inTail = post(5, { recentComments: [comment('w1')] });
    const s0 = loaded(same);
    const before = { ...s0, span: s0.span.map((p) => (p.id === top.id ? top : p.id === past.id ? past : p)), tail: { key: 'wins', posts: [inTail], more: false } };
    const still: StillThere = { ids: new Set([...before.span, inTail].map((p) => p.id)), to: cursorOf([post(12)])!, comments: new Map([[same.id, ['c1']]]) };
    expect(stalePreviews(before, range(50, 30), still)).toEqual([]);
    const wide: StillThere = { ...still, to: cursorOf([inTail])! };
    expect(stalePreviews(before, range(50, 30), wide).sort()).toEqual([past.id, inTail.id].sort());
    const s = refreshed(before, [], range(50, 30), 20, wide);
    expect(s.tail?.posts[0]?.recentComments).toEqual([]);
    expect(s.span.find((p) => p.id === same.id)).toBe(before.span.find((p) => p.id === same.id));
  });
  it('a check without comment ids (or none) changes no preview', () => {
    const deep = post(15, { recentComments: [comment('c1')] });
    const before = loaded(deep);
    expect(stalePreviews(before, range(50, 30), all(before))).toEqual([]);
    expect(stalePreviews(before, range(50, 30), null)).toEqual([]);
    expect(stalePreviews(null, range(50, 30), all(before))).toEqual([]);
    expect(refreshed(before, [], range(50, 30), 20, all(before)).span.find((p) => p.id === deep.id)).toBe(deep);
  });
});

describe('hideBlocked: someone I blocked is gone from everything loaded, at once', () => {
  const react = (userId: string) => ({ userId, reaction: 'fire' as const, createdAt: '2026-12-01T00:00:00+00:00', name: userId });
  it('their posts, their comments in a preview and their reactions go; counts wait for the next read', () => {
    const theirs = post(3, { authorId: 'bad' });
    const mixed = post(2, { recentComments: [comment('c1', 'bad'), comment('c2')], reactions: [react('bad'), react('a2')], commentCount: 2 });
    const clean = post(1, { recentComments: [comment('c3')], reactions: [react('a2')] });
    const out = hideBlocked([theirs, mixed, clean], new Set(['bad']));
    expect(out.map((p) => p.id)).toEqual([mixed.id, clean.id]);
    expect(out[0]?.recentComments.map((c) => c.id)).toEqual(['c2']);
    expect(out[0]?.reactions.map((r) => r.userId)).toEqual(['a2']);
    expect(out[0]?.commentCount).toBe(2);
    // An untouched post is the same object, so its row is not drawn again.
    expect(out[1]).toBe(clean);
  });
  it('nobody blocked: the same posts', () => {
    const rows = [post(2), post(1)];
    expect(hideBlocked(rows, new Set())).toEqual(rows);
    expect(hideBlocked(rows, new Set())[0]).toBe(rows[0]);
  });
});
