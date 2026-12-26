// Server calls for the Community tab. RLS decides everything (only an active member of this client's community sees
// or writes anything, and blocked members' content never comes back); these only shape the rows for the screens.
import {
  billingRefusal,
  CLIENT_PAUSED_MESSAGE,
  errorMessage,
  isRateLimited,
  COMMUNITY_BUCKET,
  communityPhotoPaths,
  contentTypeFor,
  isReactionKey,
  memberName,
  parseCard,
  postTitle,
  type CardRequest,
  type CommunityCard,
  type Database,
  type NotificationRow,
  type ReactionKey,
  type ReactionRow,
  type ReportReason,
} from '@caltracker/shared';
import { reportPausedRefusal } from './access';
import { POST_SELECT, PREVIEW_COMMENTS, feedIdsQuery, feedPageQuery, feedPinnedQuery, feedPostQuery, type FeedCursor, type FeedOnly } from './community-feed-query';
import { ID_CHECK_MAX, cursorOf, type StillThere } from './community-pages';
import { postErrorMessage } from './community-share';
import { reportError } from './error-reporting';
import { requireMyId } from './me';
import { isNetworkFailure } from './network-failure';
import { supabase } from './supabase';
import type { PreparedPhoto } from './community-photo';

type Tables = Database['public']['Tables'];
const SIGNED_URL_SECONDS = 60 * 60;

export type CommunityInfo = { id: string; workspaceId: string; name: string };
export type FeedImage = { id: string; path: string; thumbPath: string; width: number; height: number };
export type FeedComment = { id: string; authorId: string; authorName: string; authorAvatarPath: string | null; body: string; createdAt: string; editedAt: string | null; parentId: string | null; mentionUserId: string | null; mentionName: string | null; deletedAt: string | null; reactions: ReactionRow[] };
export type FeedPost = {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarPath: string | null;
  body: string;
  card: CommunityCard | null;
  createdAt: string;
  pinnedAt: string | null;
  /** Who pinned it (a coach), when pinned. */
  pinnedBy: string | null;
  images: FeedImage[];
  /** Reactions to the post itself (not its comments). */
  reactions: ReactionRow[];
  commentCount: number;
  /** The newest few comments, for the preview under a post in the feed (empty elsewhere). */
  recentComments: PreviewComment[];
};
export type PreviewComment = { id: string; authorId: string; authorName: string; authorAvatarPath: string | null; body: string; createdAt: string };

/** Friendly errors: no signal reads differently from a refusal. Named, so an error report's type says Community (the
 *  message, shown to the client, is never sent). */
export class CommunityError extends Error {
  override name = 'CommunityError';
}
const OFFLINE = 'You’re offline. Check your connection and try again.';
const isNetwork = (e: { message?: string } | null) => Boolean(e?.message && /network|fetch|timed? ?out|offline/i.test(e.message));
/** Throws the message to show: offline, the per-user rate limit (posts, comments, reports), or `fallback`. */
const fail = (e: { message?: string; code?: string; hint?: string } | null, fallback: string): never => {
  if (billingRefusal(e) === 'client_paused') {
    reportPausedRefusal();
    throw new CommunityError(CLIENT_PAUSED_MESSAGE);
  }
  throw new CommunityError(isNetwork(e) ? OFFLINE : isRateLimited(e) ? errorMessage('rate_limited') : fallback);
};

// The user id from supabase-js's auth events (me.ts): no extra session read per request.
const myId = (): Promise<string> => requireMyId(() => new CommunityError('You are signed out. Sign in again.'));

/** The community of my workspace, or null when I'm not (or no longer) a member. */
export async function myCommunity(workspaceId: string): Promise<CommunityInfo | null> {
  const { data, error } = await supabase
    .from('communities')
    .select('id, workspace_id, name')
    .eq('workspace_id', workspaceId)
    .eq('is_default', true)
    .maybeSingle();
  if (error) fail(error, 'Couldn’t load the community.');
  return data ? { id: data.id, workspaceId: data.workspace_id, name: data.name } : null;
}

/**
 * The community of my workspace and who its coaches are, in one request (build 18: the coaches used to be a second
 * round). Null when I'm not (or no longer) a member.
 */
export async function myCommunityWithCoaches(workspaceId: string): Promise<{ community: CommunityInfo; coaches: Set<string> } | null> {
  const { data, error } = await supabase
    .from('communities')
    .select('id, workspace_id, name, community_members(user_id, role)')
    .eq('workspace_id', workspaceId)
    .eq('is_default', true)
    .eq('community_members.role', 'coach')
    .maybeSingle();
  if (error) fail(error, 'Couldn’t load the community.');
  if (!data) return null;
  const members = (Array.isArray(data.community_members) ? data.community_members : []) as { user_id?: unknown; role?: unknown }[];
  const coaches = new Set(members.filter((m) => m.role === 'coach' && typeof m.user_id === 'string').map((m) => m.user_id as string));
  return { community: { id: data.id, workspaceId: data.workspace_id, name: data.name }, coaches };
}

/** Who is a coach here (shown with a Coach label; coaches can't be blocked). */
export async function coachIds(communityId: string): Promise<Set<string>> {
  const { data, error } = await supabase.from('community_members').select('user_id').eq('community_id', communityId).eq('role', 'coach');
  if (error) fail(error, 'Couldn’t load the community.');
  return new Set((data ?? []).map((m) => m.user_id));
}



const REACTION_SELECT = 'user_id, reaction, created_at, reactor:community_profiles(first_name, last_name)';
type ReactionSelect = { user_id: string; reaction: string; created_at: string; reactor: { first_name: string | null; last_name: string | null } | null };

/** Rows for the reaction bar; "Former member" when the name no longer resolves. */
function toReactionRows(rows: readonly ReactionSelect[]): ReactionRow[] {
  return rows.flatMap((r) =>
    isReactionKey(r.reaction)
      ? [
          {
            userId: r.user_id,
            reaction: r.reaction,
            createdAt: r.created_at,
            name: memberName(r.reactor ? { firstName: r.reactor.first_name, lastName: r.reactor.last_name } : null),
          },
        ]
      : [],
  );
}

type PostRow = {
  id: string;
  author_id: string;
  body: string;
  card: unknown;
  created_at: string;
  pinned_at: string | null;
  pinned_by: string | null;
  author: { first_name: string | null; last_name: string | null; avatar_path: string | null } | null;
  images: { id: string; position: number; path: string; thumb_path: string; width: number; height: number }[];
  reactions: (ReactionSelect & { comment_id: string | null })[];
  comments: { count: number }[];
  recent?: { id: string; author_id: string; body: string; created_at: string; author: { first_name: string | null; last_name: string | null; avatar_path: string | null } | null }[];
};

export function toFeedPost(p: PostRow): FeedPost {
  return {
    id: p.id,
    authorId: p.author_id,
    authorName: memberName(p.author ? { firstName: p.author.first_name, lastName: p.author.last_name } : null),
    authorAvatarPath: p.author?.avatar_path ?? null,
    body: p.body,
    card: parseCard(p.card),
    createdAt: p.created_at,
    pinnedAt: p.pinned_at,
    pinnedBy: p.pinned_by,
    images: [...p.images].sort((a, b) => a.position - b.position).map((i) => ({ id: i.id, path: i.path, thumbPath: i.thumb_path, width: i.width, height: i.height })),
    reactions: toReactionRows(p.reactions.filter((r) => r.comment_id === null)),
    commentCount: p.comments[0]?.count ?? 0,
    recentComments: (p.recent ?? []).map((c) => ({
      id: c.id,
      authorId: c.author_id,
      authorName: memberName(c.author ? { firstName: c.author.first_name, lastName: c.author.last_name } : null),
      authorAvatarPath: c.author?.avatar_path ?? null,
      body: c.body,
      createdAt: c.created_at,
    })),
  };
}


const LOAD_FAILED = 'Couldn’t load the community.';
const feedRows = (res: { data: unknown; error: { message?: string; code?: string; hint?: string } | null }): FeedPost[] => {
  if (res.error) fail(res.error, LOAD_FAILED);
  return ((res.data ?? []) as PostRow[]).map(toFeedPost);
};

/**
 * The top of the feed: the newest `limit` posts (one extra row says more exist) plus every pinned one, each with its
 * newest comments. With `check`, also which posts still exist from the newest down to that one (ids only), so a post
 * deleted further down the loaded pages goes away too.
 */
export async function loadFeedHead(communityId: string, limit: number, check: FeedCursor | null): Promise<{ pinned: FeedPost[]; rows: FeedPost[]; still: StillThere | null }> {
  const [latest, pinned, ids] = await Promise.all([
    feedPageQuery(supabase, communityId, { before: null, limit }),
    feedPinnedQuery(supabase, communityId),
    check ? feedIdsQuery(supabase, communityId, check, ID_CHECK_MAX) : null,
  ]);
  let still: StillThere | null = null;
  if (check && ids) {
    if (ids.error) fail(ids.error, LOAD_FAILED);
    const rows = ids.data ?? [];
    const found = rows.map((r) => ({ id: r.id, createdAt: r.created_at }));
    // A full answer may have stopped early: only what it reached was checked.
    still = {
      ids: new Set(found.map((r) => r.id)),
      to: found.length < ID_CHECK_MAX ? check : (cursorOf(found) ?? check),
      comments: new Map(rows.map((r) => [r.id, (r.recent ?? []).map((c) => c.id)])),
    };
  }
  return { pinned: feedRows(pinned), rows: feedRows(latest), still };
}

/** The `limit` posts after `before` (one extra row says more exist), of one filter when `only` is given. */
export async function loadOlderPosts(communityId: string, before: FeedCursor | null, limit: number, only: FeedOnly | null): Promise<FeedPost[]> {
  return feedRows(await feedPageQuery(supabase, communityId, { before, limit, only }));
}

/** One post as the feed shows it, or null when it is gone or hidden from this reader. */
export async function loadFeedPost(communityId: string, id: string): Promise<FeedPost | null> {
  return feedRows(await feedPostQuery(supabase, communityId, id))[0] ?? null;
}

/** The newest few posts by time (pinned ones included, in their place), for the Today tab's community card. */
export async function loadLatestPosts(communityId: string, limit: number): Promise<FeedPost[]> {
  const { data, error } = await supabase
    .from('community_posts')
    .select(POST_SELECT)
    .eq('community_id', communityId)
    .filter('comments.deleted_at', 'is', null)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) fail(error, 'Couldn’t load the community.');
  return ((data ?? []) as unknown as PostRow[]).map(toFeedPost);
}

/** My own name and photo path, for the "share a win" box. */
export async function myProfile(): Promise<{ name: string; avatarPath: string | null } | null> {
  const { data, error } = await supabase.from('profiles').select('first_name, last_name, avatar_path').eq('id', await myId()).maybeSingle();
  if (error || !data) return null;
  return { name: memberName({ firstName: data.first_name, lastName: data.last_name }), avatarPath: data.avatar_path };
}

/** Whether I already shared this workout to the community (as a workout card). */
export async function sharedWorkout(logId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('community_posts')
    .select('id')
    .eq('author_id', await myId())
    .eq('card->>kind', 'workout')
    .eq('card->>logId', logId)
    .limit(1);
  if (error) fail(error, 'Couldn’t load the community.');
  return (data ?? []).length > 0;
}

export async function loadPost(postId: string): Promise<FeedPost | null> {
  const { data, error } = await supabase.from('community_posts').select(POST_SELECT).eq('id', postId).filter('comments.deleted_at', 'is', null).maybeSingle();
  if (error) fail(error, 'Couldn’t load the post.');
  return data ? toFeedPost(data) : null;
}

export async function loadComments(postId: string): Promise<FeedComment[]> {
  const { data, error } = await supabase
    .from('community_comments')
    .select(`id, author_id, body, created_at, edited_at, parent_id, mention_user_id, deleted_at, author:community_profiles!community_comments_author_id_fkey(first_name, last_name, avatar_path), mention:community_profiles!community_comments_mention_user_id_fkey(first_name, last_name), reactions:community_reactions(${REACTION_SELECT})`)
    .eq('post_id', postId)
    .order('created_at', { ascending: true });
  if (error) fail(error, 'Couldn’t load the comments.');
  return (data ?? []).map((c) => ({
    id: c.id,
    authorId: c.author_id,
    authorName: memberName(c.author ? { firstName: c.author.first_name, lastName: c.author.last_name } : null),
    authorAvatarPath: c.author?.avatar_path ?? null,
    body: c.body,
    createdAt: c.created_at,
    editedAt: c.edited_at,
    parentId: c.parent_id,
    mentionUserId: c.mention_user_id,
    // The mentioned person's name as it is now; nobody when they are gone.
    mentionName: c.mention_user_id && c.mention ? memberName({ firstName: c.mention.first_name, lastName: c.mention.last_name }) : null,
    deletedAt: c.deleted_at,
    reactions: toReactionRows(c.reactions),
  }));
}

/** Short-lived links for private photos (community photos and profile photos). */
export async function signedUrls(bucket: string, paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data } = await supabase.storage.from(bucket).createSignedUrls(paths, SIGNED_URL_SECONDS);
  const out: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}

const alreadyUploaded = (e: { message?: string; statusCode?: string | number } | null) =>
  Boolean(e && (String(e.statusCode) === '409' || /already exists|duplicate/i.test(e.message ?? '')));

async function upload(path: string, uri: string, contentType: string) {
  let body: ArrayBuffer;
  try {
    body = await (await fetch(uri)).arrayBuffer();
  } catch {
    throw new CommunityError('Couldn’t read the photo. Please choose it again.');
  }
  // No overwrite (the bucket allows no updates): on a retry, the photo already there counts as uploaded.
  const { error } = await supabase.storage.from(COMMUNITY_BUCKET).upload(path, body, { contentType, upsert: false });
  if (error && !alreadyUploaded(error)) {
    if (!isNetworkFailure(error)) reportError('photo', error, { step: 'upload' });
    fail(error, 'Couldn’t upload a photo. Please try again.');
  }
}

/**
 * Uploads the photos (full and thumbnail) into my folder for this post, then creates it. `postId` is made once per
 * post on the phone, so tapping Retry after a failure never posts twice.
 */
export async function createPost(input: {
  postId: string;
  community: CommunityInfo;
  body: string;
  card: CardRequest | null;
  photos: PreparedPhoto[];
}): Promise<void> {
  const me = await myId();
  const images = [];
  for (const p of input.photos) {
    const paths = communityPhotoPaths(input.community.workspaceId, me, input.postId, p.id, p.ext);
    await upload(paths.path, p.fullUri, contentTypeFor(p.ext));
    await upload(paths.thumbPath, p.thumbUri, contentTypeFor(p.ext));
    images.push({ ...paths, width: p.width, height: p.height });
  }
  const { error } = await supabase.rpc('create_community_post', {
    p_id: input.postId,
    p_community_id: input.community.id,
    p_body: input.body,
    ...(input.card ? { p_card: input.card } : {}),
    p_images: images,
  });
  if (error) fail(error, postErrorMessage(error.code, input.card !== null));
}

/**
 * The card a share would post, built by the database the same way (preview_community_card), so the composer can show
 * it before posting. Null when it can't be built right now (no signal, or a refusal the Post button will explain).
 */
export async function previewCard(communityId: string, card: CardRequest): Promise<CommunityCard | null> {
  const { data, error } = await supabase.rpc('preview_community_card', { p_community_id: communityId, p_card: card });
  return error ? null : parseCard(data);
}

export async function deletePost(post: FeedPost): Promise<void> {
  const { error, count } = await supabase.from('community_posts').delete({ count: 'exact' }).eq('id', post.id);
  if (error || count === 0) fail(error, 'Couldn’t delete the post.');
  // Best effort: nothing points at the files any more.
  const files = post.images.flatMap((i) => [i.path, i.thumbPath]);
  if (files.length) await supabase.storage.from(COMMUNITY_BUCKET).remove(files);
}

export type ReactionTarget = { postId: string } | { commentId: string };

/** Adds (on) or takes back (off) one of my reactions on a post or a comment. */
export async function setReaction(target: ReactionTarget, reaction: ReactionKey, on: boolean): Promise<void> {
  if (on) {
    // The database fills in who and where (and a comment's post); the generated Insert type still lists them.
    type Insert = Tables['community_reactions']['Insert'];
    const row = ('commentId' in target ? { comment_id: target.commentId, reaction } : { post_id: target.postId, reaction }) as Partial<Insert> as Insert;
    const { error } = await supabase.from('community_reactions').insert(row);
    // Already there (a double tap) is fine.
    if (error && error.code !== '23505') fail(error, 'Couldn’t add the reaction.');
    return;
  }
  let del = supabase.from('community_reactions').delete().eq('user_id', await myId()).eq('reaction', reaction);
  del = 'commentId' in target ? del.eq('comment_id', target.commentId) : del.eq('post_id', target.postId).is('comment_id', null);
  const { error } = await del;
  if (error) fail(error, 'Couldn’t remove the reaction.');
}

/** A reply names the comment it answers (`parentId`); the database moves a reply to a reply under the top-level comment. */
export async function addComment(postId: string, body: string, parentId?: string): Promise<void> {
  const { error } = await supabase
    .from('community_comments')
    .insert({ post_id: postId, body, ...(parentId ? { parent_id: parentId } : {}) } as Tables['community_comments']['Insert']);
  if (error) fail(error, 'Couldn’t add the comment.');
}

/** Your own comment's new words (the database trims and checks them, and marks it edited; nobody is notified). */
export async function editComment(commentId: string, body: string): Promise<void> {
  const { error } = await supabase.rpc('edit_community_comment', { p_comment_id: commentId, p_body: body });
  if (error) fail(error, 'Couldn’t save the comment.');
}

export async function deleteComment(commentId: string): Promise<void> {
  const { error, count } = await supabase.from('community_comments').delete({ count: 'exact' }).eq('id', commentId);
  if (error) fail(error, 'Couldn’t delete the comment.');
  if (count === 0) {
    // A comment with replies stays as a "Comment deleted" stub (no row is deleted): check that is what happened.
    const { data } = await supabase.from('community_comments').select('deleted_at').eq('id', commentId).maybeSingle();
    if (!data?.deleted_at) fail(null, 'Couldn’t delete the comment.');
  }
}

export async function report(target: { postId?: string; commentId?: string }, reason: ReportReason, note = ''): Promise<void> {
  const { error } = await supabase.rpc('report_community_content', {
    p_reason: reason,
    ...(target.postId ? { p_post_id: target.postId } : {}),
    ...(target.commentId ? { p_comment_id: target.commentId } : {}),
    p_note: note,
  });
  if (error) fail(error, 'Couldn’t send the report. Please try again.');
}

export async function loadBlocked(): Promise<Set<string>> {
  const { data, error } = await supabase.from('community_blocks').select('blocked_id');
  if (error) fail(error, 'Couldn’t load your blocked list.');
  return new Set((data ?? []).map((b) => b.blocked_id));
}

export async function block(workspaceId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('community_blocks')
    .insert({ workspace_id: workspaceId, blocked_id: userId });
  if (error && error.code !== '23505') fail(error, 'Couldn’t block them. Please try again.');
}

export async function unblock(userId: string): Promise<void> {
  const { error } = await supabase.from('community_blocks').delete().eq('blocked_id', userId);
  if (error) fail(error, 'Couldn’t unblock them.');
}

/** People I blocked, with names (for the unblock list). */
export async function blockedPeople(): Promise<{ id: string; name: string }[]> {
  const ids = [...(await loadBlocked())];
  if (ids.length === 0) return [];
  const { data } = await supabase.from('community_profiles').select('id, first_name, last_name').in('id', ids);
  const names = new Map((data ?? []).map((p) => [p.id, memberName({ firstName: p.first_name, lastName: p.last_name })]));
  return ids.map((id) => ({ id, name: names.get(id) ?? 'Former member' }));
}

export async function loadNotifications(): Promise<NotificationRow[]> {
  const { data, error } = await supabase
    .from('community_notifications')
    .select('id, kind, post_id, comment_id, actor_id, created_at, read_at')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) fail(error, 'Couldn’t load notifications.');
  return (data ?? []).map((n) => ({
    id: n.id,
    kind: n.kind as NotificationRow['kind'],
    postId: n.post_id,
    commentId: n.comment_id,
    actorId: n.actor_id,
    createdAt: n.created_at,
    readAt: n.read_at,
  }));
}

export async function markNotificationsRead(): Promise<void> {
  const { error } = await supabase.rpc('mark_community_notifications_read');
  if (error) fail(error, 'Couldn’t update notifications.');
}

/** The first line of each post (by id) the caller can see, for the notification rows; posts that are gone or have no text are left out. */
export async function postTitlesOf(ids: string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const { data } = await supabase.from('community_posts').select('id, body').in('id', ids);
  const out: Record<string, string> = {};
  for (const p of data ?? []) {
    const title = postTitle(p.body);
    if (p.id && title) out[p.id] = title;
  }
  return out;
}

/** Display names for a set of people the caller can see in the community (community_profiles), or their coaches. */
export async function namesOf(ids: string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  const { data } = await supabase.from('community_profiles').select('id, first_name, last_name').in('id', ids);
  const out: Record<string, string> = {};
  for (const p of data ?? []) if (p.id) out[p.id] = memberName({ firstName: p.first_name, lastName: p.last_name });
  return out;
}

export { myId, PREVIEW_COMMENTS };
