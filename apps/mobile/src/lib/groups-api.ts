// Server calls for the client's group chats. RLS limits everything to groups the client is currently in; changes go
// through the group functions (mute, leave, read, report) and the narrow group_messages insert.
import {
  CLIENT_PAUSED_MESSAGE,
  billingRefusal,
  errorMessage,
  groupPhotoPaths,
  thumbPathOf,
  isAlreadyUploaded,
  isRateLimited,
  sortGroups,
  type Database,
  type ReportReason,
} from '@caltracker/shared';
import { hasSession } from './has-session';
import { isPausedRefusal, reportPausedRefusal } from './access';
import { confirmPaused } from './access-check';
import { latestMessageByGroup } from './batch-logic';
import { groupPreview, type GroupMember, type GroupMessageRow, type GroupReactionRow } from './group-logic';
import { isSignedOutAnswer, isStorageSignedOut, isNetworkFailure } from './network-failure';
import { photoUri } from './outbox-files';
import { OutboxSendError, type OutboxEntry } from './outbox';
import { loadReactionRows } from './reactions-api';
import { waitForWriter, writerNotNameable } from './writer-name';
import { supabase } from './supabase';

type Insert = Database['public']['Tables']['group_messages']['Insert'];

// edited_at and deleted_by came with the chat actions migrations: those are live before this code ships (hard gate).
const COLUMNS = 'id, sender_id, body, image_paths, client_msg_id, created_at, edited_at, deleted_at, deleted_by, images_expired_at';
const BUCKET = 'group-chat-images';
export const GROUP_PAGE_SIZE = 100;
/** Short, so a removed member's links stop working soon. */
export const GROUP_SIGNED_SECONDS = 600;

export type GroupSummary = { id: string; name: string; iconPath: string | null; archived: boolean; lastMessageAt: string | null; preview: string; unread: number };

/** The groups I am in, latest message first, with a preview (worded from `me`'s side) and my unread count. */
export async function loadGroups(workspaceId: string, me: string | null = null): Promise<GroupSummary[]> {
  const [groups, counts] = await Promise.all([
    supabase.from('group_chats').select('id, name, icon_path, last_message_at, archived_at').eq('workspace_id', workspaceId),
    supabase.rpc('group_unread_counts'),
  ]);
  if (groups.error) throw new Error(`Could not load groups: ${groups.error.message}`);
  if (counts.error) throw new Error(`Could not load groups: ${counts.error.message}`);
  const unread = new Map(counts.data.map((c) => [c.group_id, c.unread]));
  // One read for every group's latest message (was one request per group). last_message_at is the newest message's
  // created_at (the trigger), so these two filters return it; RLS still limits it to my groups.
  const withMessages = groups.data.filter((g) => g.last_message_at !== null);
  const latest = new Map<string, { body: string; image_paths: string[]; sender_id: string; deleted_at: string | null; deleted_by: string | null; group_id: string; created_at: string }>();
  if (withMessages.length > 0) {
    const { data } = await supabase
      .from('group_messages')
      .select('group_id, created_at, body, image_paths, sender_id, deleted_at, deleted_by')
      .in('group_id', withMessages.map((g) => g.id))
      .in('created_at', [...new Set(withMessages.map((g) => g.last_message_at as string))]);
    for (const [id, m] of latestMessageByGroup(data ?? [])) latest.set(id, m);
  }
  const out = groups.data.map((g): GroupSummary => {
    const m = latest.get(g.id);
    const deleted = !m || m.deleted_at === null ? null : m.deleted_by === m.sender_id ? 'sender' : 'coach';
    const preview = m ? groupPreview({ body: m.body, imagePaths: m.image_paths, deleted, mine: m.sender_id === me }) : '';
    return { id: g.id, name: g.name, iconPath: g.icon_path, archived: g.archived_at !== null, lastMessageAt: g.last_message_at, preview, unread: unread.get(g.id) ?? 0 };
  });
  return sortGroups(out);
}

export type GroupInfo = { id: string; name: string; iconPath: string | null; archived: boolean; mutedUntil: string | null; lastReadAt: string | null; members: GroupMember[] };

/** One group, or null when I am no longer in it. */
export async function loadGroup(groupId: string, me: string): Promise<GroupInfo | null> {
  const [group, mine, read, profiles] = await Promise.all([
    supabase.from('group_chats').select('id, name, icon_path, archived_at').eq('id', groupId).maybeSingle(),
    supabase.from('group_chat_members').select('muted_until, removed_at').eq('group_id', groupId).eq('user_id', me).maybeSingle(),
    supabase.from('group_chat_reads').select('last_read_at').eq('group_id', groupId).eq('user_id', me).maybeSingle(),
    supabase.rpc('group_member_profiles', { p_group_id: groupId }),
  ]);
  const failed = group.error ?? mine.error ?? read.error ?? profiles.error;
  if (failed) throw new Error(`Could not load the group: ${failed.message}`);
  if (!group.data || !mine.data || mine.data.removed_at !== null) return null;
  return {
    id: group.data.id,
    name: group.data.name,
    iconPath: group.data.icon_path,
    archived: group.data.archived_at !== null,
    mutedUntil: mine.data.muted_until,
    lastReadAt: read.data?.last_read_at ?? null,
    members: (profiles.data ?? []).map((p) => ({ userId: p.user_id, name: p.display_name ?? '', role: p.role === 'coach' ? 'coach' : 'client', avatarPath: p.avatar_path })),
  };
}

/** A page of messages, newest first; `before` is inclusive (the caller drops repeats). */
export async function loadGroupMessages(groupId: string, before?: string): Promise<GroupMessageRow[]> {
  let q = supabase
    .from('group_messages')
    .select(COLUMNS)
    .eq('group_id', groupId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(GROUP_PAGE_SIZE);
  if (before) q = q.lte('created_at', before);
  const { data, error } = await q;
  if (error) throw new Error(`Could not load messages: ${error.message}`);
  return data;
}

/** One message as stored now (after my own edit or delete); null when it can't be read or I can no longer see it. */
export async function loadGroupMessage(messageId: string): Promise<GroupMessageRow | null> {
  const { data, error } = await supabase.from('group_messages').select(COLUMNS).eq('id', messageId).maybeSingle();
  return error ? null : data;
}

/** The reactions of these group messages; null when the read failed (see loadReactionRows). */
export const loadGroupReactions = (messageIds: readonly string[]): Promise<GroupReactionRow[] | null> => loadReactionRows('group_message_reactions', messageIds);

async function uploadPhoto(path: string, uri: string, contentType: string): Promise<void> {
  let body: ArrayBuffer;
  try {
    body = await (await fetch(uri)).arrayBuffer();
  } catch {
    throw new OutboxSendError('photo', "Couldn't read the photo. Please choose it again.");
  }
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType, upsert: false });
  if (!error || isAlreadyUploaded(error)) return;
  if (isNetworkFailure(error) || isStorageSignedOut(error, await hasSession())) throw new OutboxSendError('network', error.message);
  if (isPausedRefusal(error)) {
    reportPausedRefusal();
    throw new OutboxSendError('network', CLIENT_PAUSED_MESSAGE);
  }
  if (await confirmPaused()) throw new OutboxSendError('network', CLIENT_PAUSED_MESSAGE);
  throw new OutboxSendError('photo', "Couldn't upload the photo. Please try again.");
}

/**
 * Uploads an entry's photos (under my own folder), then inserts the message, named as mine (sender_id): the database
 * accepts only the caller's own id, so it is refused when someone else is signed in by then, and waits. Safe to repeat.
 */
export async function sendGroupEntry(entry: OutboxEntry, workspaceId: string, me: string, writerHere: () => boolean = () => true): Promise<GroupMessageRow> {
  const groupId = entry.conversationId;
  const imagePaths: string[] = [];
  for (const p of entry.photos) {
    const target = groupPhotoPaths(workspaceId, groupId, me, p.id, p.ext);
    const type = p.ext === 'webp' ? 'image/webp' : 'image/jpeg';
    // Asked again before every file: one can take a minute on a slow line, and nothing is even tried as someone else
    // who signed in meanwhile (storage would refuse it; that stays the safety net). The message waits for its writer.
    if (!writerHere()) throw waitForWriter();
    await uploadPhoto(target.full, photoUri(p.fullUri), type);
    if (!writerHere()) throw waitForWriter();
    await uploadPhoto(target.thumb, photoUri(p.thumbUri), type);
    imagePaths.push(target.full);
  }
  const row = { group_id: groupId, body: entry.body, image_paths: imagePaths, client_msg_id: entry.clientMsgId };
  // After a slow upload it must not go out as someone else who signed in meanwhile: it waits for its writer. (The row
  // names its sender too, below; this answers without asking the server, and covers a database from before that.)
  if (!writerHere()) throw waitForWriter();
  // workspace_id is copied by a trigger (no privilege to set it), so the narrow row is cast.
  const insert = (r: typeof row & { sender_id?: string }) => supabase.from('group_messages').insert(r as Insert).select(COLUMNS).single();
  let answer = await insert({ ...row, sender_id: me });
  if (answer.error && writerNotNameable(answer.error, answer.status)) {
    // A database from before the sender could be named: as before, but still never as someone else.
    if (!writerHere()) throw waitForWriter();
    answer = await insert(row);
  }
  const { data, error, status } = answer;
  if (!error) return data;
  if (error.code === '23505') {
    const again = await supabase.from('group_messages').select(COLUMNS).eq('sender_id', me).eq('client_msg_id', entry.clientMsgId).single();
    if (!again.error) return again.data;
    if (isNetworkFailure(again.error) || isSignedOutAnswer(again.status)) throw new OutboxSendError('network', again.error.message);
    throw new OutboxSendError('refused', errorMessage('message_send_failed'));
  }
  if (isNetworkFailure(error) || isSignedOutAnswer(status)) throw new OutboxSendError('network', error.message);
  if (isRateLimited(error)) throw new OutboxSendError('refused', errorMessage('rate_limited'));
  if (billingRefusal(error) === 'client_paused') {
    reportPausedRefusal();
    throw new OutboxSendError('network', CLIENT_PAUSED_MESSAGE);
  }
  if (error.code === '42501') {
    // The database refuses a message named for someone who is not the caller: someone else is signed in. It waits.
    if (!writerHere()) throw waitForWriter();
    throw new OutboxSendError('refused', "You can't post in this group any more.");
  }
  throw new OutboxSendError('refused', errorMessage('message_send_failed'));
}

/** Signed links by path; `onLost` hears the paths that can't be read (the message was removed meanwhile). */
export async function signGroupPhotos(paths: string[], onLost: (paths: string[]) => void): Promise<Record<string, string>> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, GROUP_SIGNED_SECONDS);
  if (error || !data) return {};
  const out: Record<string, string> = {};
  const lost: string[] = [];
  for (const item of data) {
    if (item.path && item.signedUrl && !item.error) out[item.path] = item.signedUrl;
    else if (item.path && item.error) lost.push(item.path);
  }
  if (lost.length > 0) onLost(lost);
  return out;
}

/** A short-lived link to a group's icon thumbnail, or null when it can't be read (removed meanwhile, offline). */
export async function signGroupIcon(iconPath: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('group-chat-icons').createSignedUrl(thumbPathOf(iconPath), GROUP_SIGNED_SECONDS);
  return error || !data ? null : data.signedUrl;
}

function check(error: { code?: string; message: string } | null, fallback: string): void {
  if (!error) return;
  throw new Error(isRateLimited(error) ? errorMessage('rate_limited') : fallback);
}

export async function markGroupRead(groupId: string): Promise<void> {
  const { error } = await supabase.rpc('mark_group_read', { p_group_id: groupId });
  check(error, 'Couldn’t mark the group read.');
}

export async function setGroupMute(groupId: string, until: string | null): Promise<void> {
  // The generated type has no null for the argument; null is how the database turns mute off.
  const { error } = await supabase.rpc('set_group_mute', { p_group_id: groupId, p_until: until as string });
  check(error, 'Couldn’t change notifications. Please try again.');
}

export async function leaveGroup(groupId: string): Promise<void> {
  const { error } = await supabase.rpc('leave_group_chat', { p_group_id: groupId });
  check(error, 'Couldn’t leave the group. Please try again.');
}

export async function reportGroupMessage(messageId: string, reason: ReportReason): Promise<void> {
  const { error } = await supabase.rpc('report_group_message', { p_id: messageId, p_reason: reason });
  check(error, 'Couldn’t send the report. Please try again.');
}
