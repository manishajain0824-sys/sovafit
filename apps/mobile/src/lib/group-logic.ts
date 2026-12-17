// Pure rules of the client's group chats (screens in app/(app)/messages). Unit tested.
import { mergeById, type Message } from '@caltracker/shared';

/** `removed`: a coach removed it. `expired`: its photos are past the 90 days groups keep them. */
export type GroupMessage = Message & { removed?: boolean; expired?: boolean };

export type GroupMember = { userId: string; name: string; role: 'coach' | 'client'; avatarPath?: string | null };

export type GroupMessageRow = {
  id: string;
  sender_id: string;
  body: string;
  image_paths: string[];
  client_msg_id: string;
  created_at: string;
  deleted_at: string | null;
  images_expired_at: string | null;
};

export const toGroupMessage = (r: GroupMessageRow): GroupMessage => ({
  id: r.id,
  senderId: r.sender_id,
  body: r.body,
  imagePaths: r.image_paths,
  clientMsgId: r.client_msg_id,
  createdAt: r.created_at,
  removed: r.deleted_at !== null,
  expired: r.images_expired_at !== null,
});

/**
 * The thread after a fresh read of the latest page: what the server returned, plus whatever Realtime or a send added
 * while it was being read. Never a merge with the old list: a removed or blocked message only disappears this way.
 */
export function replaceThread(fetched: GroupMessage[], arrived: GroupMessage[]): GroupMessage[] {
  return mergeById(mergeById([], fetched), arrived);
}

export function senderName(members: readonly GroupMember[], userId: string): string {
  return members.find((m) => m.userId === userId)?.name || 'Former member';
}

export const memberCountLabel = (n: number): string => `${n} ${n === 1 ? 'member' : 'members'}`;

export type MemberRow = { userId: string; label: string; name: string; avatarPath: string | null; isCoach: boolean; self: boolean; opensCard: boolean };

/**
 * The group info list. A row opens the member's Community profile card only when I'm in the community, and never for
 * someone I blocked (Community hides them too); the card itself returns only what I may see.
 */
export function memberRows(members: readonly GroupMember[], me: string, blocked: ReadonlySet<string>, inCommunity: boolean): MemberRow[] {
  return members.map((m) => {
    const name = senderName(members, m.userId);
    const self = m.userId === me;
    return {
      userId: m.userId,
      label: self ? 'You' : name,
      name,
      // No photo for someone I blocked, so none is signed or shown.
      avatarPath: !self && blocked.has(m.userId) ? null : (m.avatarPath ?? null),
      isCoach: m.role === 'coach',
      self,
      opensCard: inCommunity && !blocked.has(m.userId),
    };
  });
}

/** What a long press offers. Coaches can't be blocked (database rule). */
export function canActOn(members: readonly GroupMember[], senderId: string, me: string): { report: boolean; block: boolean } {
  if (senderId === me) return { report: false, block: false };
  return { report: true, block: members.find((m) => m.userId === senderId)?.role !== 'coach' };
}

export function groupPreview(m: { body: string; imagePaths: string[]; removed: boolean }): string {
  if (m.removed) return 'Message removed';
  return m.body || (m.imagePaths.length > 0 ? 'Photo' : '');
}

/** True the first time a set of unsignable paths is seen (and remembers it), so a lasting failure reloads only once. */
export function isNewLostSet(seen: Set<string>, paths: readonly string[]): boolean {
  const key = [...paths].sort().join('|');
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
}

/** Signed icon links by path, kept for `ttlMs` (shorter than the link's life) so a list does not sign the same icon on every render. */
export function createIconUrlCache(ttlMs: number) {
  const items = new Map<string, { url: string; at: number }>();
  return {
    get: (path: string, now: number): string | undefined => {
      const hit = items.get(path);
      return hit && now - hit.at <= ttlMs ? hit.url : undefined;
    },
    set: (path: string, url: string, now: number): void => void items.set(path, { url, at: now }),
    drop: (path: string): void => void items.delete(path),
  };
}
