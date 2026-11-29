// The Community provider's state and the feed as last read, saved on the phone so the Community tab and Today's
// community card draw at once and refresh in the background (build 18, "stale-while-revalidate"). Per user (and per
// community for the feed); forgotten on Sign out. Parsing is tolerant: anything unreadable counts as none, and a post
// it can't read is dropped (never shown half). Pure parts are unit tested.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { CommunityInfo, FeedPost } from './community-api';
import { todayCacheKey } from './device-cache-keys';
import { isSignedInAs } from './me';

const VERSION = 1;

/** `caltracker.today.community.<userId>` */
export const communityStateKey = (userId: string) => todayCacheKey('community', userId);
/** `caltracker.today.feed.<userId>` */
export const communityFeedKey = (userId: string) => todayCacheKey('feed', userId);

export type CachedCommunity = { community: CommunityInfo; coaches: Set<string>; blocked: Set<string> };

const ids = (v: unknown): Set<string> => new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const obj = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

export function serializeCommunity(workspaceId: string, c: CachedCommunity): string {
  return JSON.stringify({ v: VERSION, workspaceId, community: c.community, coaches: [...c.coaches], blocked: [...c.blocked] });
}

/** The saved state for this workspace, or null (none, another coach's, unreadable). */
export function parseCachedCommunity(raw: string | null, workspaceId: string): CachedCommunity | null {
  if (!raw) return null;
  try {
    const v = obj(JSON.parse(raw));
    if (!v || v.v !== VERSION || v.workspaceId !== workspaceId) return null;
    const c = obj(v.community);
    if (!c || typeof c.id !== 'string' || c.workspaceId !== workspaceId || typeof c.name !== 'string') return null;
    return { community: { id: c.id, workspaceId, name: c.name }, coaches: ids(v.coaches), blocked: ids(v.blocked) };
  } catch {
    return null;
  }
}

const str = (v: unknown) => typeof v === 'string';
const strOrNull = (v: unknown) => v === null || typeof v === 'string';

function validPost(v: unknown): v is FeedPost {
  const p = obj(v);
  if (!p) return false;
  if (!str(p.id) || !str(p.authorId) || !str(p.authorName) || !strOrNull(p.authorAvatarPath) || !str(p.body)) return false;
  if (!str(p.createdAt) || !strOrNull(p.pinnedAt) || !strOrNull(p.pinnedBy) || typeof p.commentCount !== 'number') return false;
  if (p.card !== null && !obj(p.card)) return false;
  if (!Array.isArray(p.images) || !p.images.every((i) => { const im = obj(i); return !!im && str(im.id) && str(im.path) && str(im.thumbPath) && typeof im.width === 'number' && typeof im.height === 'number'; })) return false;
  if (!Array.isArray(p.reactions) || !p.reactions.every((r) => obj(r) !== null)) return false;
  return Array.isArray(p.recentComments) && p.recentComments.every((c) => { const cm = obj(c); return !!cm && str(cm.id) && str(cm.authorId) && str(cm.authorName) && strOrNull(cm.authorAvatarPath) && str(cm.body) && str(cm.createdAt); });
}

export function serializeFeed(communityId: string, posts: readonly FeedPost[]): string {
  return JSON.stringify({ v: VERSION, communityId, posts });
}

/** The saved feed of this community, or null. Posts it can't read are left out. */
export function parseCachedFeed(raw: string | null, communityId: string): FeedPost[] | null {
  if (!raw) return null;
  try {
    const v = obj(JSON.parse(raw));
    if (!v || v.v !== VERSION || v.communityId !== communityId || !Array.isArray(v.posts)) return null;
    return v.posts.filter(validPost);
  } catch {
    return null;
  }
}

export async function readCachedCommunity(userId: string, workspaceId: string): Promise<CachedCommunity | null> {
  try {
    return parseCachedCommunity(await AsyncStorage.getItem(communityStateKey(userId)), workspaceId);
  } catch {
    return null;
  }
}

/** Saves the state, or forgets it when there is no community any more (removed from it). Best effort. */
export async function cacheCommunity(userId: string, workspaceId: string, c: CachedCommunity | null): Promise<void> {
  try {
    if (c) {
      // Never after Sign out or an account switch (a check may answer late).
      if (isSignedInAs(userId)) await AsyncStorage.setItem(communityStateKey(userId), serializeCommunity(workspaceId, c));
    }
    else await AsyncStorage.multiRemove([communityStateKey(userId), communityFeedKey(userId)]);
  } catch {
    // a head start only
  }
}

export async function readCachedFeed(userId: string, communityId: string): Promise<FeedPost[] | null> {
  try {
    return parseCachedFeed(await AsyncStorage.getItem(communityFeedKey(userId)), communityId);
  } catch {
    return null;
  }
}

export async function cacheFeed(userId: string, communityId: string, posts: readonly FeedPost[]): Promise<void> {
  if (!isSignedInAs(userId)) return;
  try {
    await AsyncStorage.setItem(communityFeedKey(userId), serializeFeed(communityId, posts));
  } catch {
    // a head start only
  }
}
