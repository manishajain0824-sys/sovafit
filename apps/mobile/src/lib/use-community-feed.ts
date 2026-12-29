// The community feed for the tab: one loader per signed-in person and community (community-feed-loader.ts), fed with the
// real reads. Signing out or another community closes the loader, so nothing still on its way is shown or saved.
import { useCallback, useEffect, useState } from 'react';
import { loadFeedHead, loadFeedPost, loadOlderPosts } from './community-api';
import { cacheFeed, readCachedFeed } from './community-cache';
import { createFeedLoader, onlyKey, type FeedLoader, type FeedView } from './community-feed-loader';
import type { FeedOnly } from './community-feed-query';

const NOTHING: FeedView = { posts: null, fromSaved: false, loading: false, failed: false, older: 'end' };

export function useCommunityFeed(me: string, communityId: string | null, only: FeedOnly | null) {
  const [live, setLive] = useState<{ loader: FeedLoader; view: FeedView } | null>(null);
  useEffect(() => {
    if (!me || !communityId) return;
    const loader: FeedLoader = createFeedLoader(
      {
        head: (limit, check) => loadFeedHead(communityId, limit, check),
        older: (before, limit, filter) => loadOlderPosts(communityId, before, limit, filter),
        post: (id) => loadFeedPost(communityId, id),
        save: (posts) => void cacheFeed(me, communityId, posts),
      },
      (view) => setLive({ loader, view }),
    );
    setLive({ loader, view: loader.view() });
    // The feed saved at the last read shows at once; the server's replaces it.
    void readCachedFeed(me, communityId).then((saved) => saved && loader.showSaved(saved));
    return () => {
      loader.close();
      setLive((now) => (now?.loader === loader ? null : now));
    };
  }, [me, communityId]);

  const loader = live?.loader ?? null;
  const key = onlyKey(only);
  useEffect(() => {
    loader?.setOnly(only);
    // `key` says when the filter changed; `only` is a new object on every draw.
     
  }, [loader, key]);

  return {
    view: live?.view ?? NOTHING,
    /** Reads the top again and keeps the place. A new function once the feed can be read, so a focused screen starts it. */
    reload: useCallback(() => loader?.reload() ?? Promise.resolve(), [loader]),
    /** Back to the first page (pull to refresh). */
    restart: useCallback(() => loader?.restart() ?? Promise.resolve(), [loader]),
    loadOlder: useCallback(() => void loader?.loadOlder(), [loader]),
    retryOlder: useCallback(() => void loader?.retryOlder(), [loader]),
    topUp: useCallback((shown: number) => loader?.topUp(shown), [loader]),
    postChanged: useCallback((id: string) => void loader?.postChanged(id), [loader]),
  };
}
