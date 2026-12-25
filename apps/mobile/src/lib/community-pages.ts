// The community feed as pages (pure rules, no network): what is loaded, where the next page starts, and how a fresh read
// of the top joins the older pages already on screen. The loader (community-feed-loader.ts) does the reading.
import type { FeedPost } from './community-api';
import type { FeedCursor } from './community-feed-query';

/** Posts per page. */
export const PAGE_SIZE = 20;
/** A reload reads again at most this many of the newest posts in full; older loaded pages only get the still-there check. */
export const HEAD_MAX = 60;
/** The still-there check reads at most this many ids (the server never returns more than 1,000 rows). */
export const ID_CHECK_MAX = 1000;

/** Older posts of one filter (Wins or the coach's), read past the end of `span` so a filter never pages through everything. */
export type FeedTail = { key: string; posts: FeedPost[]; more: boolean };

/**
 * `pinned`: every pinned post. `span`: the newest posts in the server's order, with no gaps down to its last one.
 * `more`: the server has posts after `span`. `tail`: see FeedTail.
 */
export type FeedPages = { pinned: FeedPost[]; span: FeedPost[]; more: boolean; tail: FeedTail | null };

/** A reload reads again by themselves at most this many posts whose preview changed further down. */
export const STALE_MAX = 10;

/**
 * Posts that still exist, from the newest down to `to` (inclusive). `comments`: for each of them, the ids of the comments
 * its preview shows now (a post without comments may be left out).
 */
export type StillThere = { ids: ReadonlySet<string>; to: FeedCursor; comments?: ReadonlyMap<string, readonly string[]> };

type Placed = { createdAt: string; id: string };

/**
 * `p` comes after `c` in the feed (older; at the same time, the smaller id), the same comparison as sortFeed. Comparing
 * the server's time text is exact: every stamp has the same zone, and "+" sorts before "." and the digits, so a stamp
 * with fewer decimals sorts before the same stamp with more.
 */
export const isOlder = (p: Placed, c: FeedCursor): boolean => p.createdAt < c.createdAt || (p.createdAt === c.createdAt && p.id < c.id);

export const cursorOf = (rows: readonly Placed[]): FeedCursor | null => {
  const last = rows[rows.length - 1];
  return last ? { createdAt: last.createdAt, id: last.id } : null;
};

export const sameCursor = (a: FeedCursor | null, b: FeedCursor | null): boolean =>
  a === b || (a !== null && b !== null && a.createdAt === b.createdAt && a.id === b.id);

/** The first page. `rows` is what the server sent for `size` posts: one extra row means more exist. */
export function firstPage(pinned: readonly FeedPost[], rows: readonly FeedPost[], size: number = PAGE_SIZE): FeedPages {
  return { pinned: [...pinned], span: rows.slice(0, size), more: rows.length > size, tail: null };
}

/**
 * A fresh read of the newest `limit` posts joins what is loaded. Older loaded pages stay only when the fresh rows reach
 * into them (so no post can be missing in between); otherwise the feed starts again from the fresh rows. A loaded post
 * that the still-there check did not find is dropped.
 */
export function refreshed(state: FeedPages | null, pinned: readonly FeedPost[], rows: readonly FeedPost[], limit: number, still: StillThere | null = null): FeedPages {
  const more = rows.length > limit;
  const fresh = rows.slice(0, limit);
  const boundary = cursorOf(fresh);
  if (!state || !more || !boundary) return { pinned: [...pinned], span: fresh, more, tail: null };
  const have = new Set(fresh.map((p) => p.id));
  const joined = state.span.length === 0 || state.span.some((p) => have.has(p.id));
  if (!joined) return { pinned: [...pinned], span: fresh, more: true, tail: null };
  const gone = (p: FeedPost) => still !== null && !isOlder(p, still.to) && !still.ids.has(p.id);
  // A kept post is an old copy: it is pinned only if the fresh pinned list says so, and a comment the server no longer
  // lists for it leaves its preview now (the loader reads that post again for the rest, see stalePreviews).
  const pins = new Set(pinned.map((p) => p.id));
  const current = (p: FeedPost): FeedPost => {
    const unpin = (p.pinnedAt !== null || p.pinnedBy !== null) && !pins.has(p.id);
    const left = missingComments(p, still);
    if (!unpin && left === null) return p;
    return { ...p, ...(unpin ? { pinnedAt: null, pinnedBy: null } : {}), ...(left ? { recentComments: left } : {}) };
  };
  const kept = state.span.filter((p) => isOlder(p, boundary) && !have.has(p.id) && !gone(p)).map(current);
  const tail = state.tail ? { ...state.tail, posts: state.tail.posts.filter((p) => !gone(p)).map(current) } : null;
  return { pinned: [...pinned], span: [...fresh, ...kept], more: kept.length > 0 ? state.more : true, tail };
}

/** The preview comments of `p` that the check still lists, or null when all of them are (or `p` was not checked). */
function missingComments(p: FeedPost, still: StillThere | null): FeedPost['recentComments'] | null {
  if (!still?.comments || p.recentComments.length === 0 || isOlder(p, still.to) || !still.ids.has(p.id)) return null;
  const now = still.comments.get(p.id) ?? [];
  const left = p.recentComments.filter((c) => now.includes(c.id));
  return left.length === p.recentComments.length ? null : left;
}

/**
 * Loaded posts, not among the ones just read again in full (`fresh`), whose preview shows a comment the server no longer
 * lists: deleted, hidden from this reader, or pushed out by newer ones. `refreshed` takes that comment out; these posts
 * are read again for the rest.
 */
export function stalePreviews(state: FeedPages | null, fresh: readonly FeedPost[], still: StillThere | null): string[] {
  if (!state || !still?.comments) return [];
  const have = new Set(fresh.map((p) => p.id));
  const out = new Set<string>();
  for (const p of [...state.span, ...(state.tail?.posts ?? [])]) if (!have.has(p.id) && missingComments(p, still) !== null) out.add(p.id);
  return [...out];
}

/**
 * Everything loaded without the people I blocked: their posts, their comments in a preview and their reactions. The
 * server already leaves them out of every read; this hides them in what was read before the block, at once. A post
 * with nothing of theirs is returned as it is (the same object).
 */
export function hideBlocked(posts: readonly FeedPost[], blocked: ReadonlySet<string>): FeedPost[] {
  if (blocked.size === 0) return [...posts];
  const out: FeedPost[] = [];
  for (const p of posts) {
    if (blocked.has(p.authorId)) continue;
    const comments = p.recentComments.some((c) => blocked.has(c.authorId));
    const reactions = p.reactions.some((r) => blocked.has(r.userId));
    out.push(
      comments || reactions
        ? { ...p, recentComments: p.recentComments.filter((c) => !blocked.has(c.authorId)), reactions: p.reactions.filter((r) => !blocked.has(r.userId)) }
        : p,
    );
  }
  return out;
}

const without = (rows: readonly FeedPost[], have: ReadonlySet<string>) => rows.filter((p) => !have.has(p.id));

/** The next page joins the end. A post already loaded is not added twice. */
export function withOlder(state: FeedPages, rows: readonly FeedPost[], size: number = PAGE_SIZE): FeedPages {
  const page = without(rows.slice(0, size), new Set(state.span.map((p) => p.id)));
  return { ...state, span: [...state.span, ...page], more: rows.length > size };
}

/** The next page of one filter joins that filter's older posts. */
export function withTail(state: FeedPages, key: string, rows: readonly FeedPost[], size: number = PAGE_SIZE): FeedPages {
  const before = state.tail?.key === key ? state.tail.posts : [];
  const page = without(rows.slice(0, size), new Set(before.map((p) => p.id)));
  return { ...state, tail: { key, posts: [...before, ...page], more: rows.length > size } };
}

/**
 * Where the next older page starts, or null at the end. With a filter (`key`), the page is read with that filter, after
 * the filter's own older posts, or after `span` when it has none yet.
 */
export function olderFrom(state: FeedPages, key: string | null): { before: FeedCursor | null; tail: boolean } | null {
  if (!state.more) return null;
  if (key === null) return { before: cursorOf(state.span), tail: false };
  const tail = state.tail?.key === key ? state.tail : null;
  if (tail && !tail.more) return null;
  return { before: cursorOf(tail?.posts ?? []) ?? cursorOf(state.span), tail: true };
}

/** One post read again: replaced where it is loaded, or taken out everywhere when it is gone (`post` null). */
export function withPost(state: FeedPages, id: string, post: FeedPost | null): FeedPages {
  const swap = (rows: readonly FeedPost[]) => rows.flatMap((p) => (p.id !== id ? [p] : post ? [post] : []));
  const pinned = state.pinned.filter((p) => p.id !== id);
  if (post?.pinnedAt) pinned.push(post);
  return { pinned, span: swap(state.span), more: state.more, tail: state.tail ? { ...state.tail, posts: swap(state.tail.posts) } : null };
}

/** Every loaded post once (the screen sorts them): pinned, the newest pages, and the older posts of the filter in use. */
export function allPosts(state: FeedPages, key: string | null): FeedPost[] {
  const byId = new Map<string, FeedPost>();
  const tail = key !== null && state.tail?.key === key ? state.tail.posts : [];
  for (const p of [...tail, ...state.span, ...state.pinned]) byId.set(p.id, p);
  return [...byId.values()];
}

/** How many of the newest posts a reload reads again. */
export const headLimit = (state: FeedPages | null): number => Math.min(Math.max(state?.span.length ?? 0, PAGE_SIZE), HEAD_MAX);

/** The oldest loaded post when a reload of `limit` posts does not cover everything loaded: the still-there check runs down to it. */
export function checkFrom(state: FeedPages | null, key: string | null, limit: number): FeedCursor | null {
  if (!state) return null;
  const tail = key !== null && state.tail?.key === key ? state.tail.posts : [];
  if (state.span.length <= limit && tail.length === 0) return null;
  return cursorOf(tail) ?? cursorOf(state.span);
}

/** What is kept for offline: the pinned posts and the first page only. */
export function savedCopy(state: FeedPages): FeedPost[] {
  return allPosts({ pinned: state.pinned, span: state.span.slice(0, PAGE_SIZE), more: state.more, tail: null }, null);
}

/** Fewer rows on screen than one page while the server has more (a filter, blocked or reported posts): read on without waiting for a scroll. */
export const needsTopUp = (p: { shown: number; older: 'idle' | 'loading' | 'failed' | 'end' }): boolean => p.older === 'idle' && p.shown < PAGE_SIZE;
