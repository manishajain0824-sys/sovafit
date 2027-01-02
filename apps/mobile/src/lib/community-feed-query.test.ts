import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { Database } from '@caltracker/shared';
import { feedIdsQuery, feedPageQuery, feedPinnedQuery, feedPostQuery, feedQuery } from './community-feed-query';

const client = createClient<Database>('http://localhost:54321', 'anon-key', { auth: { persistSession: false } });
// The builder keeps the request it will send; read it without sending anything.
const urlOf = (q: unknown) => (q as { url: URL }).url;

describe('feedQuery', () => {
  const url = urlOf(feedQuery(client, 'c1'));

  it('reads the community posts of one community', () => {
    expect(url.pathname).toBe('/rest/v1/community_posts');
    expect(url.searchParams.get('community_id')).toBe('eq.c1');
  });

  it('brings each post’s newest comments, at most two per post', () => {
    expect(url.searchParams.get('select')).toMatch(/recent:community_comments\(id,author_id,body,created_at,author:community_profiles!community_comments_author_id_fkey\(first_name,last_name,avatar_path\)\)/);
    expect(url.searchParams.get('recent.order')).toBe('created_at.desc');
    expect(url.searchParams.get('recent.limit')).toBe('2');
  });

  it('the preview is comments only: no replies, no deleted-comment stubs', () => {
    expect(url.searchParams.get('recent.parent_id')).toBe('is.null');
    expect(url.searchParams.get('recent.deleted_at')).toBe('is.null');
  });

  it('counts live comments only, so the feed agrees with the post page', () => {
    expect(url.searchParams.get('comments.deleted_at')).toBe('is.null');
  });

  it('still counts all comments and loads reactions and photos', () => {
    const select = url.searchParams.get('select') ?? '';
    expect(select).toContain('comments:community_comments(count)');
    expect(select).toContain('reactions:community_reactions(');
    expect(select).toContain('images:community_post_images(');
    expect(select).toContain('pinned_by');
  });
});

describe('feedPageQuery (the feed loads as you scroll)', () => {
  const ID = '11111111-1111-4111-8111-111111111111';
  const AT = '2026-12-24T10:00:00.123456+00:00';

  it('the first page is the newest posts by time, then id, and asks for one extra row', () => {
    const url = urlOf(feedPageQuery(client, 'c1', { before: null, limit: 20 }));
    expect(url.searchParams.get('community_id')).toBe('eq.c1');
    expect(url.searchParams.get('order')).toBe('created_at.desc,id.desc');
    expect(url.searchParams.get('limit')).toBe('21');
    expect(url.searchParams.get('or')).toBeNull();
    // The comment preview and the live-comment count ride along, as on the old feed.
    expect(url.searchParams.get('recent.limit')).toBe('2');
    expect(url.searchParams.get('comments.deleted_at')).toBe('is.null');
  });

  it('a later page starts strictly after the last post: older time, or the same time and a smaller id', () => {
    const url = urlOf(feedPageQuery(client, 'c1', { before: { createdAt: AT, id: ID }, limit: 20 }));
    expect(url.searchParams.get('or')).toBe(`(created_at.lt."${AT}",and(created_at.eq."${AT}",id.lt.${ID}))`);
    // A plain bound on the time as well, so the feed index is entered at the cursor.
    expect(url.searchParams.get('created_at')).toBe(`lte.${AT}`);
    expect(url.searchParams.get('order')).toBe('created_at.desc,id.desc');
    expect(url.searchParams.get('limit')).toBe('21');
  });

  it('the time goes out exactly as the server wrote it (the + of the zone is escaped in the address)', () => {
    const url = urlOf(feedPageQuery(client, 'c1', { before: { createdAt: AT, id: ID }, limit: 20 }));
    expect(url.search).toContain('%2B00%3A00');
    expect(url.search).not.toContain('+00:00');
  });

  it('never puts anything but a server time and a uuid into the filter', () => {
    expect(() => feedPageQuery(client, 'c1', { before: { createdAt: `${AT}),id.gt.0`, id: ID }, limit: 20 })).toThrow('bad_feed_cursor');
    expect(() => feedPageQuery(client, 'c1', { before: { createdAt: AT, id: 'x),or(id.gt.0' }, limit: 20 })).toThrow('bad_feed_cursor');
  });

  it('Recipes pages are shared recipe posts only', () => {
    const recipes = urlOf(feedPageQuery(client, 'c1', { before: null, limit: 20, only: { filter: 'recipes' } }));
    expect(recipes.searchParams.get('card->>kind')).toBe('eq.recipe');
  });

  it('Wins pages are posts with a card; coach pages are posts by the coaches', () => {
    const wins = urlOf(feedPageQuery(client, 'c1', { before: null, limit: 20, only: { filter: 'wins' } }));
    expect(wins.searchParams.get('card')).toBe('not.is.null');
    const coach = urlOf(feedPageQuery(client, 'c1', { before: null, limit: 20, only: { filter: 'coach', coachIds: ['a', 'b'] } }));
    expect(coach.searchParams.get('author_id')).toBe('in.(a,b)');
    expect(urlOf(feedPageQuery(client, 'c1', { before: null, limit: 20 })).searchParams.get('card')).toBeNull();
  });

  it('pinned posts, one post and the still-there check stay inside the community', () => {
    const pinned = urlOf(feedPinnedQuery(client, 'c1'));
    expect(pinned.searchParams.get('pinned_at')).toBe('not.is.null');
    expect(pinned.searchParams.get('community_id')).toBe('eq.c1');
    const one = urlOf(feedPostQuery(client, 'c1', ID));
    expect(one.searchParams.get('id')).toBe(`eq.${ID}`);
    expect(one.searchParams.get('community_id')).toBe('eq.c1');
    const ids = urlOf(feedIdsQuery(client, 'c1', { createdAt: AT, id: ID }, 1000));
    // With the ids of each post's preview comments (the same two the feed shows), so a deleted comment is noticed.
    expect(ids.searchParams.get('select')).toBe('id,created_at,recent:community_comments(id)');
    expect(ids.searchParams.get('recent.parent_id')).toBe('is.null');
    expect(ids.searchParams.get('recent.deleted_at')).toBe('is.null');
    expect(ids.searchParams.get('recent.order')).toBe('created_at.desc');
    expect(ids.searchParams.get('recent.limit')).toBe('2');
    expect(ids.searchParams.get('community_id')).toBe('eq.c1');
    expect(ids.searchParams.get('or')).toBe(`(created_at.gt."${AT}",and(created_at.eq."${AT}",id.gte.${ID}))`);
    expect(ids.searchParams.get('created_at')).toBe(`gte.${AT}`);
    expect(ids.searchParams.get('limit')).toBe('1000');
  });
});
