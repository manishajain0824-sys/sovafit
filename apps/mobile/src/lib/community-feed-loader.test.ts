import { describe, expect, it } from 'vitest';
import type { FeedPost } from './community-api';
import { createFeedLoader, onlyKey, type FeedSource, type FeedView } from './community-feed-loader';
import type { FeedCursor, FeedOnly } from './community-feed-query';
import { isOlder, type StillThere } from './community-pages';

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
const num = (p: FeedPost) => Number(p.id.slice(-12));
const WIN = { kind: 'workout' } as unknown as FeedPost['card'];

/**
 * A pretend server: `posts` is the community (any order). Every read is answered from it the way the real queries answer
 * (newest first by time then id, strictly after the cursor, one extra row), when the test lets the read through.
 */
function server(initial: FeedPost[]) {
  const db = { posts: [...initial], offline: false };
  const sorted = () => [...db.posts].sort((a, b) => (isOlder(a, { createdAt: b.createdAt, id: b.id }) ? 1 : -1));
  const calls: string[] = [];
  const saved: FeedPost[][] = [];
  const gates: (() => void)[] = [];
  let held = false;
  const pass = async <T>(name: string, answer: () => T): Promise<T> => {
    calls.push(name);
    if (held) await new Promise<void>((r) => gates.push(r));
    if (db.offline) throw new Error('offline');
    return answer();
  };
  const matches = (p: FeedPost, only: FeedOnly | null) => !only || (only.filter === 'coach' ? only.coachIds.includes(p.authorId) : p.card !== null);
  const source: FeedSource = {
    head: (limit, check) =>
      pass(`head ${limit}${check ? ' +check' : ''}`, () => {
        const all = sorted();
        const there = all.filter((p) => !check || !isOlder(p, check));
        const still: StillThere | null = check ? { ids: new Set(there.map((p) => p.id)), to: check, comments: new Map(there.map((p) => [p.id, p.recentComments.map((c) => c.id)])) } : null;
        return { pinned: all.filter((p) => p.pinnedAt), rows: all.slice(0, limit + 1), still };
      }),
    older: (before: FeedCursor | null, limit, only) =>
      pass(`older ${before ? Number(before.id.slice(-12)) : 'top'}${only ? ` ${onlyKey(only)}` : ''}`, () =>
        sorted()
          .filter((p) => (!before || isOlder(p, before)) && matches(p, only))
          .slice(0, limit + 1),
      ),
    post: (id) => pass(`post ${Number(id.slice(-12))}`, () => db.posts.find((p) => p.id === id) ?? null),
    save: (posts) => void saved.push(posts),
  };
  return {
    db,
    source,
    calls,
    saved,
    /** Reads wait until `release`. */
    hold: () => void (held = true),
    release: async (n = gates.length) => {
      for (const g of gates.splice(0, n)) g();
      await tick();
    },
    free: () => void (held = false),
  };
}
const tick = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};
const range = (hi: number, lo: number) => Array.from({ length: hi - lo + 1 }, (_, i) => post(hi - i));
const shown = (v: FeedView) => (v.posts ?? []).map(num).sort((a, b) => b - a);

function open(initial: FeedPost[]) {
  const s = server(initial);
  const views: FeedView[] = [];
  const feed = createFeedLoader(s.source, (v) => views.push(v));
  return { ...s, feed, views, last: () => feed.view() };
}

describe('opening the community', () => {
  it('shows the 20 newest of 200 posts and saves that first page', async () => {
    const t = open(range(200, 1));
    await t.feed.reload();
    expect(shown(t.last())).toEqual(range(200, 181).map(num));
    expect(t.last()).toMatchObject({ older: 'idle', loading: false, failed: false, fromSaved: false });
    expect(t.calls).toEqual(['head 20']);
    expect(t.saved).toHaveLength(1);
    expect(t.saved[0]).toHaveLength(20);
  });
  it('exactly 20 posts: all there, the end, no second read', async () => {
    const t = open(range(20, 1));
    await t.feed.reload();
    expect(shown(t.last())).toHaveLength(20);
    expect(t.last().older).toBe('end');
    await t.feed.loadOlder();
    t.feed.topUp(20);
    expect(t.calls).toEqual(['head 20']);
  });
  it('fewer than 20 posts, and an empty community', async () => {
    const few = open(range(6, 1));
    await few.feed.reload();
    expect(shown(few.last())).toHaveLength(6);
    expect(few.last().older).toBe('end');
    few.feed.topUp(6);
    await tick();
    expect(few.calls).toEqual(['head 20']);
    const none = open([]);
    await none.feed.reload();
    expect(none.last()).toMatchObject({ posts: [], older: 'end' });
  });
  it('the saved copy shows first, then the server’s feed replaces it; the bottom of a saved copy is read on once the feed is there', async () => {
    const t = open(range(200, 1));
    t.hold();
    const reading = t.feed.reload();
    t.feed.showSaved([post(150)]);
    expect(t.last()).toMatchObject({ fromSaved: true, loading: true, older: 'end' });
    expect(shown(t.last())).toEqual([150]);
    // The end of the saved copy is reached before the first read is back: nothing to page from yet, and the list will not
    // ask again at the same height, so the ask is kept (once, however often it came).
    await t.feed.loadOlder();
    await t.feed.loadOlder();
    expect(t.calls).toEqual(['head 20']);
    await t.release();
    await reading;
    expect(t.last().fromSaved).toBe(false);
    expect(shown(t.last())[0]).toBe(200);
    expect(t.calls).toEqual(['head 20', 'older 181']);
    expect(t.last().older).toBe('loading');
    await t.release();
    expect(shown(t.last())).toEqual(range(200, 161).map(num));
    // Kept for one read only.
    t.free();
    await t.feed.reload();
    expect(t.calls.filter((c) => c.startsWith('older'))).toEqual(['older 181']);
    // A saved copy never replaces a feed that was read.
    t.feed.showSaved([post(1)]);
    expect(shown(t.last())[0]).toBe(200);
  });
  it('the first read fails: the saved copy stays, the failure is reported, a later read recovers', async () => {
    const t = open(range(30, 1));
    t.db.offline = true;
    t.feed.showSaved([post(9)]);
    await t.feed.reload();
    expect(t.last()).toMatchObject({ failed: true, fromSaved: false, loading: false, older: 'end' });
    expect(shown(t.last())).toEqual([9]);
    expect(t.saved).toHaveLength(0);
    t.db.offline = false;
    await t.feed.reload();
    expect(t.last().failed).toBe(false);
    expect(shown(t.last())).toHaveLength(20);
  });
});

describe('scrolling down', () => {
  it('loads page after page to the end: every post once, in order', async () => {
    const t = open(range(45, 1));
    await t.feed.reload();
    await t.feed.loadOlder();
    expect(shown(t.last())).toEqual(range(45, 6).map(num));
    await t.feed.loadOlder();
    expect(shown(t.last())).toEqual(range(45, 1).map(num));
    expect(t.last().older).toBe('end');
    await t.feed.loadOlder();
    expect(t.calls).toEqual(['head 20', 'older 26', 'older 6']);
  });
  it('a double request at the bottom is one read', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    t.hold();
    const a = t.feed.loadOlder();
    const b = t.feed.loadOlder();
    t.feed.topUp(3);
    expect(t.last().older).toBe('loading');
    await t.release();
    await Promise.all([a, b]);
    expect(t.calls.filter((c) => c.startsWith('older'))).toEqual(['older 81']);
    expect(shown(t.last())).toHaveLength(40);
  });
  it('posts with the same time stamp: none twice, none skipped across pages', async () => {
    const at = '2026-12-24T10:00:00.5+00:00';
    const t = open(Array.from({ length: 55 }, (_, i) => post(i + 1, { createdAt: at })));
    await t.feed.reload();
    await t.feed.loadOlder();
    await t.feed.loadOlder();
    expect(shown(t.last())).toEqual(range(55, 1).map(num));
    expect(t.last().older).toBe('end');
  });
  it('a new post while scrolling: the next page neither repeats nor skips, and the new post arrives with the reload', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    t.db.posts.push(post(101), post(102));
    await t.feed.loadOlder();
    expect(shown(t.last())).toEqual(range(100, 61).map(num));
    await t.feed.reload();
    expect(shown(t.last())).toEqual(range(102, 61).map(num));
    await t.feed.loadOlder();
    expect(shown(t.last())).toEqual(range(102, 41).map(num));
  });
  it('a post deleted between pages (even the last one loaded): no hole, no repeat, and the reload drops it', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    t.db.posts = t.db.posts.filter((p) => ![81, 80, 95].includes(num(p)));
    await t.feed.loadOlder();
    expect(shown(t.last())).toEqual([...range(100, 81).map(num), ...range(79, 60).map(num)]);
    await t.feed.reload();
    // The reload reads 40 posts again (as many as were loaded): the deleted ones are gone and the list stays whole.
    expect(shown(t.last())).toEqual(range(100, 58).map(num).filter((n) => ![95, 81, 80].includes(n)));
  });
  it('offline halfway: the bottom says it failed, nothing loaded is lost, Try again goes on from the same place', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    t.db.offline = true;
    await t.feed.loadOlder();
    expect(t.last().older).toBe('failed');
    expect(shown(t.last())).toHaveLength(20);
    // Scrolling again does not hammer the server.
    await t.feed.loadOlder();
    t.feed.topUp(1);
    expect(t.calls.filter((c) => c.startsWith('older'))).toHaveLength(1);
    t.db.offline = false;
    await t.feed.retryOlder();
    expect(t.last().older).toBe('idle');
    expect(shown(t.last())).toEqual(range(100, 61).map(num));
  });
  it('a reload that works clears the failed line', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    t.db.offline = true;
    await t.feed.loadOlder();
    t.db.offline = false;
    await t.feed.reload();
    expect(t.last().older).toBe('idle');
  });
});

describe('reloads keep the place', () => {
  it('a reload reads the loaded posts again in one request and keeps them all', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    await t.feed.loadOlder();
    await t.feed.reload();
    expect(t.calls[t.calls.length - 1]).toBe('head 40');
    expect(shown(t.last())).toEqual(range(100, 61).map(num));
    expect(t.saved[t.saved.length - 1]).toHaveLength(20);
  });
  it('deep in the feed: 60 are read again, and a post deleted below them still goes away', async () => {
    const t = open(range(200, 1));
    await t.feed.reload();
    for (let i = 0; i < 4; i += 1) await t.feed.loadOlder();
    expect(shown(t.last())).toHaveLength(100);
    t.db.posts = t.db.posts.filter((p) => num(p) !== 105);
    await t.feed.reload();
    expect(t.calls[t.calls.length - 1]).toBe('head 60 +check');
    expect(shown(t.last())).toEqual(range(200, 101).map(num).filter((n) => n !== 105));
    await t.feed.loadOlder();
    expect(shown(t.last())).toHaveLength(119);
  });
  it('reloads asked while one is on its way run once more after it, not side by side', async () => {
    const t = open(range(30, 1));
    t.hold();
    const a = t.feed.reload();
    void t.feed.reload();
    void t.feed.reload();
    expect(t.calls).toEqual(['head 20']);
    t.db.posts.push(post(31));
    await t.release();
    expect(t.calls).toEqual(['head 20', 'head 20']);
    await t.release();
    await a;
    expect(t.last().loading).toBe(false);
    expect(shown(t.last())[0]).toBe(31);
  });
  it('an older page asked before the feed started again is thrown away', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    t.hold();
    const older = t.feed.loadOlder();
    t.free();
    // 70 new posts: the reload cannot join the old pages, so the feed starts again from the newest.
    t.db.posts.push(...range(170, 101));
    await t.feed.reload();
    expect(shown(t.last())).toEqual(range(170, 151).map(num));
    await t.release();
    await older;
    expect(shown(t.last())).toEqual(range(170, 151).map(num));
    expect(t.last().older).toBe('idle');
    await t.feed.loadOlder();
    expect(shown(t.last())).toEqual(range(170, 131).map(num));
  });
});

describe('pull to refresh goes back to the first page', () => {
  it('forgets the older pages and an older page still on its way', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    await t.feed.loadOlder();
    t.hold();
    const older = t.feed.loadOlder();
    t.free();
    t.db.posts.push(post(101));
    await t.feed.restart();
    expect(t.calls[t.calls.length - 1]).toBe('head 20');
    expect(shown(t.last())).toEqual(range(101, 82).map(num));
    await t.release();
    await older;
    expect(shown(t.last())).toEqual(range(101, 82).map(num));
    expect(t.last().older).toBe('idle');
  });
  it('a failed pull keeps what was on screen', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    await t.feed.loadOlder();
    t.db.offline = true;
    await t.feed.restart();
    expect(t.last().failed).toBe(true);
    expect(shown(t.last())).toHaveLength(40);
  });
});

describe('signing out, or another person', () => {
  it('nothing still on its way is shown or saved after close', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    const before = t.views.length;
    t.hold();
    const a = t.feed.reload();
    const b = t.feed.loadOlder();
    const c = t.feed.postChanged(post(100).id);
    t.feed.close();
    await t.release();
    await Promise.all([a, b, c]);
    expect(t.saved).toHaveLength(1);
    expect(t.views.length).toBe(before + 2); // the two "loading" reports from before the close
    await t.feed.reload();
    await t.feed.restart();
    await t.feed.loadOlder();
    t.feed.showSaved([post(1)]);
    expect(t.calls.filter((c) => c.startsWith('head'))).toHaveLength(2);
  });
});

describe('filters read their own older posts', () => {
  const community = () => range(300, 1).map((p) => (num(p) % 25 === 0 ? { ...p, card: WIN } : num(p) % 40 === 0 ? { ...p, authorId: 'coach' } : p));
  const wins = (v: FeedView) => (v.posts ?? []).filter((p) => p.card !== null).map(num).sort((a, b) => b - a);

  it('Wins: one read brings the older wins, without paging through every post', async () => {
    const t = open(community());
    await t.feed.reload();
    t.feed.setOnly({ filter: 'wins' });
    expect(wins(t.last())).toEqual([300]);
    t.feed.topUp(1);
    await tick();
    expect(t.calls).toEqual(['head 20', 'older 281 wins']);
    expect(wins(t.last())).toEqual([300, 275, 250, 225, 200, 175, 150, 125, 100, 75, 50, 25]);
    expect(t.last().older).toBe('end');
  });
  it('back to All: the feed goes on from its own last post, and the wins read for the filter are not mixed in', async () => {
    const t = open(community());
    await t.feed.reload();
    t.feed.setOnly({ filter: 'wins' });
    await t.feed.loadOlder();
    t.feed.setOnly(null);
    expect(shown(t.last())).toEqual(range(300, 281).map(num));
    await t.feed.loadOlder();
    expect(shown(t.last())).toEqual(range(300, 261).map(num));
  });
  it('the coach filter reads the coaches’ posts; with no coach there is nothing to read', async () => {
    const t = open(community());
    await t.feed.reload();
    t.feed.setOnly({ filter: 'coach', coachIds: ['coach'] });
    await t.feed.loadOlder();
    expect(t.calls[1]).toBe('older 281 coach:coach');
    expect((t.last().posts ?? []).filter((p) => p.authorId === 'coach').map(num).sort((a, b) => b - a)).toEqual([280, 240, 160, 120, 80, 40]);
    t.feed.setOnly({ filter: 'coach', coachIds: [] });
    expect(t.last().older).toBe('end');
    await t.feed.loadOlder();
    expect(t.calls).toHaveLength(2);
  });
  it('a page asked for one filter is not shown under another', async () => {
    const t = open(community());
    await t.feed.reload();
    t.feed.setOnly({ filter: 'wins' });
    t.hold();
    const a = t.feed.loadOlder();
    t.feed.setOnly({ filter: 'coach', coachIds: ['coach'] });
    expect(t.last().older).toBe('idle');
    await t.release();
    await a;
    expect(wins(t.last())).toEqual([300]);
  });
  it('the same filter set again changes nothing', async () => {
    const t = open(community());
    await t.feed.reload();
    t.feed.setOnly({ filter: 'wins' });
    await t.feed.loadOlder();
    const n = t.views.length;
    t.feed.setOnly({ filter: 'wins' });
    expect(t.views.length).toBe(n);
    expect(wins(t.last())).toHaveLength(12);
  });
});

describe('one post changed', () => {
  it('only that post is read again, wherever it is loaded', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    await t.feed.loadOlder();
    t.db.posts = t.db.posts.map((p) => (num(p) === 65 ? { ...p, commentCount: 4 } : p));
    await t.feed.postChanged(post(65).id);
    expect(t.calls[t.calls.length - 1]).toBe('post 65');
    expect(t.last().posts?.find((p) => num(p) === 65)?.commentCount).toBe(4);
    expect(shown(t.last())).toHaveLength(40);
  });
  it('a deleted post leaves the list', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    t.db.posts = t.db.posts.filter((p) => num(p) !== 90);
    await t.feed.postChanged(post(90).id);
    expect(shown(t.last())).not.toContain(90);
    expect(shown(t.last())).toHaveLength(19);
  });
  it('a reload that started before the change cannot bring the old copy back', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    t.hold();
    const reload = t.feed.reload(); // reads the old copy
    t.free();
    t.db.posts = t.db.posts.map((p) => (num(p) === 95 ? { ...p, commentCount: 7 } : p));
    await t.feed.postChanged(post(95).id);
    expect(t.last().posts?.find((p) => num(p) === 95)?.commentCount).toBe(7);
    await t.release();
    await reload;
    expect(t.calls.filter((c) => c.startsWith('head'))).toHaveLength(3);
    expect(t.last().posts?.find((p) => num(p) === 95)?.commentCount).toBe(7);
  });
  it('coming back from a post: that post and the top are read once each', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    const changed = t.feed.postChanged(post(95).id);
    await t.feed.reload();
    await changed;
    await tick();
    expect(t.calls).toEqual(['head 20', 'post 95', 'head 20']);
  });
  it('if that read fails, the top is read again instead', async () => {
    const t = open(range(100, 1));
    await t.feed.reload();
    t.source.post = () => Promise.reject(new Error('x'));
    await t.feed.postChanged(post(95).id);
    await tick();
    expect(t.calls.filter((c) => c.startsWith('head'))).toHaveLength(2);
  });
});

describe('review fixes', () => {
  const comment = (id: string) => ({ id, authorId: 'a2', authorName: 'Bo', authorAvatarPath: null, body: `comment ${id}`, createdAt: '2026-12-01T00:00:00+00:00' });

  it('the bottom of the saved copy was reached and the first read failed: read on after the first read that works', async () => {
    const t = open(range(200, 1));
    t.db.offline = true;
    t.feed.showSaved(range(200, 181));
    await t.feed.loadOlder();
    await t.feed.reload();
    expect(t.last()).toMatchObject({ failed: true });
    expect(t.calls).toEqual(['head 20']);
    t.db.offline = false;
    await t.feed.reload();
    await tick();
    expect(t.calls).toEqual(['head 20', 'head 20', 'older 181']);
    expect(shown(t.last())).toEqual(range(200, 161).map(num));
  });
  it('no ask at the bottom: nothing is read on by itself', async () => {
    const t = open(range(200, 1));
    t.feed.showSaved(range(200, 181));
    await t.feed.reload();
    await tick();
    expect(t.calls).toEqual(['head 20']);
  });

  it('a comment deleted on a post far down: its text goes with the reload and that post alone is read again', async () => {
    const deep = post(125, { recentComments: [comment('c1')], commentCount: 1 });
    const t = open(range(200, 1).map((p) => (p.id === deep.id ? deep : p)));
    await t.feed.reload();
    for (let i = 0; i < 3; i += 1) await t.feed.loadOlder(); // 200..121
    expect(t.last().posts?.find((p) => p.id === deep.id)?.recentComments).toHaveLength(1);
    t.db.posts = t.db.posts.map((p) => (p.id === deep.id ? { ...deep, recentComments: [], commentCount: 0 } : p));
    t.calls.length = 0;
    t.hold();
    const reading = t.feed.reload();
    await t.release();
    await reading;
    // The text is gone as soon as the reload lands, before the post itself is back.
    expect(t.last().posts?.find((p) => p.id === deep.id)).toMatchObject({ recentComments: [], commentCount: 1 });
    expect(t.calls).toEqual(['head 60 +check', 'post 125']);
    await t.release();
    expect(t.last().posts?.find((p) => p.id === deep.id)).toMatchObject({ recentComments: [], commentCount: 0 });
    expect(shown(t.last())).toEqual(range(200, 121).map(num));
    // Nothing left to fix: the next reload reads no post by itself.
    t.free();
    t.calls.length = 0;
    await t.feed.reload();
    await tick();
    expect(t.calls).toEqual(['head 60 +check']);
  });
  it('many previews changed while away: at most ten posts are read again by themselves', async () => {
    const t = open(range(200, 1).map((p) => ({ ...p, recentComments: [comment(`c${num(p)}`)] })));
    await t.feed.reload();
    for (let i = 0; i < 3; i += 1) await t.feed.loadOlder();
    t.db.posts = t.db.posts.map((p) => ({ ...p, recentComments: [] }));
    t.calls.length = 0;
    await t.feed.reload();
    await tick();
    expect(t.calls.filter((c) => c.startsWith('post'))).toHaveLength(10);
    expect((t.last().posts ?? []).every((p) => p.recentComments.length === 0)).toBe(true);
  });
});

