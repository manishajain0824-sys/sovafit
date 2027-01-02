// Reads the community feed page by page for one signed-in person and one community. No React and no network of its own:
// the screen's hook (use-community-feed.ts) gives it the reads and shows what it reports. The rules are in community-pages.ts.
import type { FeedPost } from './community-api';
import type { FeedCursor, FeedOnly } from './community-feed-query';
import {
  allPosts,
  checkFrom,
  firstPage,
  headLimit,
  needsTopUp,
  olderFrom,
  PAGE_SIZE,
  refreshed,
  sameCursor,
  savedCopy,
  STALE_MAX,
  stalePreviews,
  withOlder,
  withPost,
  withTail,
  type FeedPages,
  type StillThere,
} from './community-pages';

/** The bottom of the list: nothing shown (`idle`, `end`), the grey shapes (`loading`), or the line with "Try again" (`failed`). */
export type OlderState = 'idle' | 'loading' | 'failed' | 'end';

export type FeedView = {
  /** Every loaded post (the screen orders and filters them), or null before the first read or saved copy. */
  posts: FeedPost[] | null;
  /** The saved copy is on screen and the first read has not finished. */
  fromSaved: boolean;
  /** A read of the top is on its way. */
  loading: boolean;
  /** The last read of the top failed. */
  failed: boolean;
  older: OlderState;
};

export type FeedSource = {
  /** The newest `limit` posts (plus the extra row), every pinned post, and the still-there check down to `check` when asked. */
  head(limit: number, check: FeedCursor | null): Promise<{ pinned: FeedPost[]; rows: FeedPost[]; still: StillThere | null }>;
  /** The `limit` posts after `before` (plus the extra row), of one filter when `only` is given. */
  older(before: FeedCursor | null, limit: number, only: FeedOnly | null): Promise<FeedPost[]>;
  /** One post, or null when it is gone. */
  post(id: string): Promise<FeedPost | null>;
  /** Keeps the first page for offline. */
  save(posts: FeedPost[]): void;
};

export const onlyKey = (only: FeedOnly | null): string | null =>
  only === null ? null : only.filter === 'coach' ? `coach:${[...only.coachIds].sort().join(',')}` : only.filter;

export type FeedLoader = ReturnType<typeof createFeedLoader>;

export function createFeedLoader(source: FeedSource, onChange: (view: FeedView) => void) {
  let pages: FeedPages | null = null;
  let saved: FeedPost[] | null = null;
  let fromSaved = false;
  let closed = false;
  let failed = false;
  // One read of the top at a time; a reload asked meanwhile runs once more after it, so the last answer is the newest.
  let running: Promise<void> | null = null;
  let queued: 'reload' | 'restart' | null = null;
  // The read of the top that is on its way (0: none), so a single post read can tell whether that read began before it.
  let topSeq = 0;
  let reading = 0;
  // One older page at a time. A restart or a filter change forgets the request on its way.
  let olderBusy: symbol | null = null;
  let olderFailed = false;
  // The bottom of the saved copy was reached before the first read came back: the list does not ask again at the same
  // height, so the next page is read once the feed is there.
  let olderWanted = false;
  let only: FeedOnly | null = null;
  let key: string | null = null;

  const ask = () => {
    if (!pages) return null;
    if (only?.filter === 'coach' && only.coachIds.length === 0) return null;
    return olderFrom(pages, key);
  };
  const view = (): FeedView => ({
    posts: pages ? allPosts(pages, key) : saved,
    fromSaved,
    loading: running !== null,
    failed,
    older: !pages || ask() === null ? 'end' : olderBusy ? 'loading' : olderFailed ? 'failed' : 'idle',
  });
  const emit = () => {
    if (!closed) onChange(view());
  };

  const readTop = async (restart: boolean) => {
    if (restart) {
      olderBusy = null;
      olderFailed = false;
    }
    const limit = restart ? PAGE_SIZE : headLimit(pages);
    const check = restart ? null : checkFrom(pages, key, limit);
    const seq = (topSeq += 1);
    reading = seq;
    try {
      const got = await source.head(limit, check);
      if (reading === seq) reading = 0;
      if (closed) return;
      const stale = restart ? [] : stalePreviews(pages, [...got.rows.slice(0, limit), ...got.pinned], got.still).slice(0, STALE_MAX);
      pages = restart ? firstPage(got.pinned, got.rows, limit) : refreshed(pages, got.pinned, got.rows, limit, got.still);
      failed = false;
      olderFailed = false;
      source.save(savedCopy(pages));
      // A comment was deleted on a post below the ones read again: its text is already out, the post is read for the rest.
      for (const id of stale) void readPost(id);
      if (olderWanted) {
        olderWanted = false;
        void loadOlder();
      }
    } catch {
      if (reading === seq) reading = 0;
      if (closed) return;
      failed = true;
    }
    fromSaved = false;
  };

  /** One post read again, quietly: a failure leaves it as it is until the next reload. */
  const readPost = async (id: string): Promise<void> => {
    try {
      const post = await source.post(id);
      if (closed || !pages) return;
      pages = withPost(pages, id, post);
      emit();
    } catch {
      // Its count waits for the next read.
    }
  };

  const run = (restart: boolean): Promise<void> => {
    if (closed) return Promise.resolve();
    if (running) {
      queued = restart || queued === 'restart' ? 'restart' : 'reload';
      return running;
    }
    let done = false;
    const work = (async () => {
      let next: boolean | null = restart;
      while (next !== null) {
        queued = null;
        await readTop(next);
        emit();
        next = closed || queued === null ? null : queued === 'restart';
      }
      done = true;
      running = null;
      emit();
    })();
    running = done ? null : work;
    emit();
    return work;
  };

  const loadOlder = async (): Promise<void> => {
    if (closed || olderBusy || olderFailed) return;
    if (!pages) {
      olderWanted = true;
      return;
    }
    const asked = ask();
    if (!asked) return;
    const token = Symbol('older');
    olderBusy = token;
    const askedKey = key;
    emit();
    try {
      const rows = await source.older(asked.before, PAGE_SIZE, asked.tail ? only : null);
      if (closed || olderBusy !== token) return;
      // Joined only when the feed still ends where this page was asked from (a reload may have started it again).
      const now = ask();
      if (pages && now && now.tail === asked.tail && sameCursor(now.before, asked.before)) {
        pages = asked.tail && askedKey !== null ? withTail(pages, askedKey, rows) : withOlder(pages, rows);
      }
    } catch {
      if (closed || olderBusy !== token) return;
      olderFailed = true;
    }
    olderBusy = null;
    emit();
  };

  return {
    view,
    /** The feed saved at the last visit shows until the first read lands (never over a feed already read). */
    showSaved(posts: FeedPost[]) {
      if (closed || pages || saved) return;
      saved = posts;
      fromSaved = true;
      emit();
    },
    /** Reads the top again and keeps the older pages and the place (a live change, coming back to the tab). */
    reload: () => run(false),
    /** Back to the first page (pull to refresh). */
    restart: () => run(true),
    /** The next older page. Does nothing while one is on its way, after a failure (until `retryOlder`) or at the end. */
    loadOlder,
    retryOlder() {
      olderFailed = false;
      return loadOlder();
    },
    /** Reads on when fewer rows than a page are on screen and the server has more. */
    topUp(shown: number) {
      if (needsTopUp({ shown, older: view().older })) void loadOlder();
    },
    /** The filter in use: its older pages are read with the filter. Changing it forgets the other filter's older posts. */
    setOnly(next: FeedOnly | null) {
      const k = onlyKey(next);
      only = next;
      if (k === key) return;
      key = k;
      olderBusy = null;
      if (pages?.tail) pages = { ...pages, tail: null };
      emit();
    },
    /** One post changed (my reaction, a delete, a pin): read just that post again. */
    async postChanged(id: string): Promise<void> {
      if (closed) return;
      const before = reading;
      try {
        const post = await source.post(id);
        if (closed || !pages) return;
        pages = withPost(pages, id, post);
        // A read of the top that began before this change and is still on its way may bring the old copy: read once
        // more after it. (A read that began later is new enough.)
        if (before !== 0 && reading === before && queued === null) queued = 'reload';
        emit();
      } catch {
        void run(false);
      }
    },
    /** Signed out, or another community: nothing still on its way is shown or saved. */
    close() {
      closed = true;
    },
  };
}
