// Group chat and broadcast rules shared by the apps. The limits mirror the database (20261214800000..300).
import type { ErrorCode } from '../analytics/error-codes';
import type { PhotoExt } from './photos';

export const GROUP_NAME_MAX = 60;
/** Clients in a group (coaches are not counted). */
export const GROUP_MAX_CLIENTS = 20;
export const GROUP_MAX_PHOTOS = 2;
/** The group photo bucket refuses anything bigger. */
export const GROUP_PHOTO_MAX_BYTES = 1048576;
export const BROADCAST_MAX_RECIPIENTS = 200;

/** `{workspace}/{group}/{sender}/{id}.{ext}` and its thumbnail (the sender segment must be the uploader). */
export function groupPhotoPaths(workspaceId: string, groupId: string, senderId: string, photoId: string, ext: PhotoExt = 'webp'): { full: string; thumb: string } {
  const base = `${workspaceId}/${groupId}/${senderId}/${photoId}`;
  return { full: `${base}.${ext}`, thumb: `${base}-thumb.${ext}` };
}

/**
 * `{workspace}/{group}/{id}.{ext}` and its thumbnail in the group-chat-icons bucket (the coach uploads both, then
 * set_group_chat_icon stores the first one in group_chats.icon_path).
 */
export function groupIconPaths(workspaceId: string, groupId: string, iconId: string, ext: PhotoExt = 'webp'): { full: string; thumb: string } {
  const base = `${workspaceId}/${groupId}/${iconId}`;
  return { full: `${base}.${ext}`, thumb: `${base}-thumb.${ext}` };
}

export function groupNameProblem(name: string): 'group_name_invalid' | null {
  const trimmed = name.trim();
  return trimmed === '' || trimmed.length > GROUP_NAME_MAX ? 'group_name_invalid' : null;
}

export function broadcastAudienceProblem(count: number): 'broadcast_no_recipients' | 'broadcast_too_many' | null {
  if (count < 1) return 'broadcast_no_recipients';
  return count > BROADCAST_MAX_RECIPIENTS ? 'broadcast_too_many' : null;
}

export function broadcastSummary(sent: number, skipped: number): string {
  const base = `Sent to ${sent} ${sent === 1 ? 'client' : 'clients'}.`;
  return skipped > 0 ? `${base} ${skipped} skipped: paused, or no longer your client.` : base;
}

const BY_HINT: Record<string, ErrorCode> = {
  group_full: 'group_full',
  group_limit: 'group_limit',
  bad_name: 'group_name_invalid',
  bad_icon: 'group_icon_invalid',
  too_many_files: 'group_icon_limit',
  not_a_client: 'group_not_client',
  not_a_member: 'group_not_member',
  archived: 'group_archived',
  group_archived: 'group_archived',
  edit_too_late: 'message_edit_too_late',
  delete_too_late: 'message_delete_too_late',
  message_gone: 'message_gone',
  no_recipients: 'broadcast_no_recipients',
  too_many_recipients: 'broadcast_too_many',
  broadcasts_per_day: 'broadcast_limit_reached',
  deliveries_per_day: 'broadcast_deliveries_limit',
};

/** The code for a refusal the group and broadcast functions name in their hint, or null. */
export function groupRefusal(error: { code?: string | null; hint?: string | null } | null): ErrorCode | null {
  return (error?.hint && BY_HINT[error.hint]) || null;
}

export type MuteChoice = '1h' | '8h' | 'forever' | 'off';

/** The time `set_group_mute` takes for a choice ('infinity' = until turned on again; null = not muted). */
export function muteUntil(choice: MuteChoice, now: Date): string | null {
  if (choice === 'off') return null;
  if (choice === 'forever') return 'infinity';
  return new Date(now.getTime() + (choice === '1h' ? 1 : 8) * 3_600_000).toISOString();
}

export function isMuted(mutedUntil: string | null, now: Date): boolean {
  return mutedUntil !== null && (mutedUntil === 'infinity' || Date.parse(mutedUntil) > now.getTime());
}

export function unreadGroupTotal(groups: readonly { unread: number }[]): number {
  return groups.reduce((n, g) => n + g.unread, 0);
}

/** Latest message first; groups with none last, by name. */
export function sortGroups<T extends { name: string; lastMessageAt: string | null }>(groups: readonly T[]): T[] {
  const at = (g: T) => (g.lastMessageAt ? Date.parse(g.lastMessageAt) : -Infinity);
  return [...groups].sort((a, b) => at(b) - at(a) || a.name.localeCompare(b.name));
}

/** The name over a group bubble: a coach is "Coach Sam" (first name), as in the header. Empty without a name. */
export function groupSenderLabel({ name, role }: { name: string; role: 'coach' | 'admin' | 'client' }): string {
  if (role !== 'coach') return name;
  const [first = '', second] = name.trim().split(/\s+/);
  if (first === 'Coach') return second ? `Coach ${second}` : first;
  return first ? `Coach ${first}` : '';
}

/**
 * The group chat header's second line: first names, clients A to Z, then coaches ("Coach Sam"), then "You" when the
 * reader is a member. A member without a name is left out.
 */
export function groupMemberLine(members: readonly { userId: string; name: string; role: 'coach' | 'admin' | 'client' }[], me: string): string {
  const firstOf = (name: string) => name.trim().split(/\s+/)[0] ?? '';
  const others = members.filter((m) => m.userId !== me);
  const clients = others.filter((m) => m.role !== 'coach').map((m) => firstOf(m.name)).filter(Boolean);
  const coaches = others
    .filter((m) => m.role === 'coach')
    .map((m) => groupSenderLabel({ name: m.name, role: 'coach' }))
    .filter(Boolean);
  const names = [...clients.sort((a, b) => a.localeCompare(b)), ...coaches.sort((a, b) => a.localeCompare(b))];
  if (others.length < members.length) names.push('You');
  return names.join(', ');
}
