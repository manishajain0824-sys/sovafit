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
  not_a_client: 'group_not_client',
  archived: 'group_archived',
  no_recipients: 'broadcast_no_recipients',
  too_many_recipients: 'broadcast_too_many',
  broadcasts_per_day: 'broadcast_limit_reached',
  deliveries_per_day: 'broadcast_deliveries_limit',
};

/** The code for a refusal the group and broadcast functions name in their hint, or null. */
export function groupRefusal(error: { code?: string | null; hint?: string | null } | null): ErrorCode | null {
  return (error?.hint && BY_HINT[error.hint]) || null;
}
