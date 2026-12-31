// The community feed's query, apart from the app's client so a test can check the request it builds.
import type { SupabaseClient } from '@supabase/supabase-js';
import { isUuid, type Database } from '@caltracker/shared';

/** How many comments each feed post brings along for its preview. */
export const PREVIEW_COMMENTS = 2;

export const POST_SELECT = `id, author_id, body, card, created_at, pinned_at, pinned_by,
  author:community_profiles(first_name, last_name, avatar_path),
  images:community_post_images(id, position, path, thumb_path, width, height),
  reactions:community_reactions(user_id, comment_id, reaction, created_at, reactor:community_profiles(first_name, last_name)),
  comments:community_comments(count)`;

// The feed also brings each post's newest comments (RLS on community_comments applies, so blocked members' comments
// never come back), ordered and limited per post by PostgREST (`recent.order`, `recent.limit`).
const FEED_SELECT = `${POST_SELECT},
  recent:community_comments(id, author_id, body, created_at, author:community_profiles!community_comments_author_id_fkey(first_name, last_name, avatar_path))`;

export const feedQuery = (client: SupabaseClient<Database>, communityId: string) =>
  client
    .from('community_posts')
    .select(FEED_SELECT)
    .eq('community_id', communityId)
    .order('created_at', { referencedTable: 'recent', ascending: false })
    // The count is live comments and replies only: deleted-comment stubs are not counted (the post page and the web agree).
    .filter('comments.deleted_at', 'is', null)
    // The preview is comments, not replies or deleted-comment stubs.
    .filter('recent.parent_id', 'is', null)
    .filter('recent.deleted_at', 'is', null)
    .limit(PREVIEW_COMMENTS, { referencedTable: 'recent' });

/** Where a page ends: the time and id of its last post. The next page is everything after it, so a post is never read twice or skipped when new ones arrive or several share a time. */
export type FeedCursor = { createdAt: string; id: string };

/** A page of one filter only: posts with a card ("wins"), shared recipes, or written by these people (the coaches). */
export type FeedOnly = { filter: 'wins' } | { filter: 'recipes' } | { filter: 'coach'; coachIds: readonly string[] };

const STAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d(:?\d\d)?)$/;

/** The cursor as two quoted filter values. Only a server time and a uuid go into a filter. */
function cursorValues(c: FeedCursor): { at: string; id: string } {
  if (!STAMP.test(c.createdAt) || !isUuid(c.id)) throw new Error('bad_feed_cursor');
  return { at: `"${c.createdAt}"`, id: c.id };
}

/**
 * One page of the feed, newest first: the `limit` posts after `before` (or the newest ones), plus ONE extra row, which only
 * says whether more exist. Posts are ordered by time and then id, and the page starts strictly after the cursor's (time, id).
 */
export function feedPageQuery(client: SupabaseClient<Database>, communityId: string, page: { before: FeedCursor | null; limit: number; only?: FeedOnly | null }) {
  let q = feedQuery(client, communityId);
  if (page.before) {
    const c = cursorValues(page.before);
    // The plain time bound lets the database start at the cursor in the feed index instead of walking down from the newest post.
    q = q.lte('created_at', page.before.createdAt).or(`created_at.lt.${c.at},and(created_at.eq.${c.at},id.lt.${c.id})`);
  }
  if (page.only?.filter === 'wins') q = q.not('card', 'is', null);
  if (page.only?.filter === 'recipes') q = q.eq('card->>kind', 'recipe');
  if (page.only?.filter === 'coach') q = q.in('author_id', [...page.only.coachIds]);
  return q
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(page.limit + 1);
}

/** Every pinned post (they show first, whatever their age). */
export const feedPinnedQuery = (client: SupabaseClient<Database>, communityId: string) => feedQuery(client, communityId).not('pinned_at', 'is', null);

/** One post as the feed shows it, or no row when it is gone or hidden from this reader. */
export const feedPostQuery = (client: SupabaseClient<Database>, communityId: string, id: string) => feedQuery(client, communityId).eq('id', id);

/**
 * Which posts still exist from the newest down to `from` (inclusive), at most `max`: ids and times only, each with the
 * ids of the comments its preview shows (the same ones as feedQuery), so a deleted comment is noticed further down too.
 */
export function feedIdsQuery(client: SupabaseClient<Database>, communityId: string, from: FeedCursor, max: number) {
  const c = cursorValues(from);
  return client
    .from('community_posts')
    .select('id, created_at, recent:community_comments(id)')
    .eq('community_id', communityId)
    .order('created_at', { referencedTable: 'recent', ascending: false })
    .filter('recent.parent_id', 'is', null)
    .filter('recent.deleted_at', 'is', null)
    .limit(PREVIEW_COMMENTS, { referencedTable: 'recent' })
    .gte('created_at', from.createdAt)
    .or(`created_at.gt.${c.at},and(created_at.eq.${c.at},id.gte.${c.id})`)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(max);
}
