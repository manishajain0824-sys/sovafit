'use server';

import { BROADCAST_MAX_RECIPIENTS, GROUP_MAX_CLIENTS, GROUP_MAX_PHOTOS, MESSAGE_BODY_MAX, MESSAGE_REACTION_KEYS, broadcastAudienceProblem, groupNameProblem, groupRefusal, type ReactionKey } from '@caltracker/shared';
import { revalidatePath } from 'next/cache';
import { fail, failFor, type ActionFailure } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { GROUP_MESSAGE_COLUMNS, type GroupMessageRow } from './group-data';
import type { Outcome } from './actions';

// Every action starts with requireCoach(). The database does the real authorization: each function below refuses
// (42501) anyone who does not coach the group's workspace, and RLS lets only a coach or a current member post.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const isIdList = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every(isId);

type DbError = { code?: string | null; message?: string | null; hint?: string | null };

function refused(error: DbError, fallback: Parameters<typeof fail>[0], where: string): ActionFailure {
  const named = groupRefusal(error);
  if (named) return fail(named, where);
  if (error.code === '42501') return fail('group_not_allowed', where);
  return failFor(error, fallback, where);
}

export async function sendGroupMessage(input: {
  group_id: string;
  body: string;
  image_paths: string[];
  client_msg_id: string;
}): Promise<Outcome<{ message: GroupMessageRow }>> {
  const where = 'action:messages.sendGroupMessage';
  const { userId } = await requireCoach();
  if (!isId(input?.group_id) || !isId(input.client_msg_id) || typeof input.body !== 'string' || !Array.isArray(input.image_paths)) return fail('request_invalid', where);
  if (input.body.length > 4000) return fail('message_too_long', where);
  if (input.image_paths.length > GROUP_MAX_PHOTOS) return fail('group_photo_limit', where);
  if (input.body.trim() === '' && input.image_paths.length === 0) return fail('message_empty', where);
  const supabase = await createServerSupabase();
  // Only the four columns the database allows. The other columns the generated type requires are set by a trigger.
  const row = { group_id: input.group_id, body: input.body, image_paths: input.image_paths, client_msg_id: input.client_msg_id };
  const { data, error } = await supabase
    .from('group_messages')
    .insert(row as typeof row & { workspace_id: string })
    .select(GROUP_MESSAGE_COLUMNS)
    .single();
  if (!error) return { ok: true, message: data };
  if (error.code === '23505') {
    // Already stored by an earlier try of this send.
    const again = await supabase.from('group_messages').select(GROUP_MESSAGE_COLUMNS).eq('sender_id', userId).eq('client_msg_id', input.client_msg_id).single();
    if (!again.error) return { ok: true, message: again.data };
    return fail('message_send_failed', where);
  }
  return refused(error, 'message_send_failed', where);
}

export async function markGroupRead(groupId: string): Promise<Outcome> {
  const where = 'action:messages.markGroupRead';
  await requireCoach();
  if (!isId(groupId)) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('mark_group_read', { p_group_id: groupId });
  return error ? fail('message_read_failed', where) : { ok: true };
}

export async function createGroup(name: string, clientIds: string[]): Promise<Outcome<{ id: string }>> {
  const where = 'action:messages.createGroup';
  const { workspaceId } = await requireCoach();
  if (typeof name !== 'string' || !isIdList(clientIds, GROUP_MAX_CLIENTS)) return fail('request_invalid', where);
  const badName = groupNameProblem(name);
  if (badName) return fail(badName, where);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('create_group_chat', { p_workspace_id: workspaceId, p_name: name.trim(), p_client_ids: clientIds });
  if (!error) return { ok: true, id: data };
  // Here the only rate limit is the 10 new groups a day.
  if (error.code === 'PT429') return fail('group_create_limit', where);
  return refused(error, 'group_save_failed', where);
}

export async function renameGroup(groupId: string, name: string): Promise<Outcome> {
  const where = 'action:messages.renameGroup';
  await requireCoach();
  if (!isId(groupId) || typeof name !== 'string') return fail('request_invalid', where);
  const badName = groupNameProblem(name);
  if (badName) return fail(badName, where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('rename_group_chat', { p_group_id: groupId, p_name: name.trim() });
  return error ? refused(error, 'group_save_failed', where) : { ok: true };
}

const ICON_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg)$/i;

/** Sets the group's icon to a file the browser has just uploaded to group-chat-icons, or removes it (null). */
export async function setGroupIcon(groupId: string, path: string | null): Promise<Outcome> {
  const where = 'action:messages.setGroupIcon';
  await requireCoach();
  if (!isId(groupId) || (path !== null && (typeof path !== 'string' || ICON_PATH.exec(path)?.[1]?.toLowerCase() !== groupId.toLowerCase()))) {
    return fail('request_invalid', where);
  }
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('set_group_chat_icon', { p_group_id: groupId, p_path: path as string }); // the generated type has no null; null removes the icon
  if (error) return refused(error, 'group_icon_failed', where);
  revalidatePath('/messages', 'layout');
  return { ok: true };
}

export async function addMembers(groupId: string, clientIds: string[]): Promise<Outcome> {
  const where = 'action:messages.addMembers';
  await requireCoach();
  if (!isId(groupId) || !isIdList(clientIds, GROUP_MAX_CLIENTS) || clientIds.length === 0) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('add_group_members', { p_group_id: groupId, p_client_ids: clientIds });
  return error ? refused(error, 'group_save_failed', where) : { ok: true };
}

export async function removeMember(groupId: string, userId: string): Promise<Outcome> {
  const where = 'action:messages.removeMember';
  await requireCoach();
  if (!isId(groupId) || !isId(userId)) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('remove_group_member', { p_group_id: groupId, p_user_id: userId });
  return error ? refused(error, 'group_save_failed', where) : { ok: true };
}

/** A coach makes a member of the group an admin of it, or takes that off. The database refuses anyone who is not in the group. */
export async function setGroupAdmin(groupId: string, userId: string, admin: boolean): Promise<Outcome> {
  const where = 'action:messages.setGroupAdmin';
  await requireCoach();
  if (!isId(groupId) || !isId(userId) || typeof admin !== 'boolean') return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('set_group_admin', { p_group_id: groupId, p_user_id: userId, p_admin: admin });
  return error ? refused(error, 'group_admin_failed', where) : { ok: true };
}

export async function archiveGroup(groupId: string): Promise<Outcome> {
  const where = 'action:messages.archiveGroup';
  await requireCoach();
  if (!isId(groupId)) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('archive_group_chat', { p_group_id: groupId });
  return error ? refused(error, 'group_save_failed', where) : { ok: true };
}

export async function removeGroupMessage(messageId: string): Promise<Outcome> {
  const where = 'action:messages.removeGroupMessage';
  await requireCoach();
  if (!isId(messageId)) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('remove_group_message', { p_id: messageId });
  return error ? refused(error, 'group_message_remove_failed', where) : { ok: true };
}

// Reactions, edit and delete of a group message. Each is one database function that decides for itself (sender,
// 15 minutes, 2 days, archived, deleted); a refusal comes back as a hint (edit_too_late, delete_too_late, message_gone,
// group_archived).
// Nothing here is queued: with no connection the call fails and the screen goes back.

/** `reaction` null takes your reaction off. */
export async function setGroupReaction(messageId: string, reaction: ReactionKey | null): Promise<Outcome<{ row?: { reaction: ReactionKey | null; updatedAt: string } | null }>> {
  const where = 'action:messages.setGroupReaction';
  const { userId } = await requireCoach();
  if (!isId(messageId) || (reaction !== null && !MESSAGE_REACTION_KEYS.includes(reaction))) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  // The generated type has no null; null takes the reaction off.
  const { error } = await supabase.rpc('set_group_reaction', { p_message_id: messageId, p_reaction: reaction as string });
  if (error) return refused(error, 'message_react_failed', where);
  // The stored row (with the server's own time) wins over what the screen guessed. The save worked: a failed read-back
  // leaves `row` out (the screen keeps its guess), which is not the same as `row: null` (no row stored).
  const { data, error: readError } = await supabase.from('group_message_reactions').select('reaction, updated_at').eq('message_id', messageId).eq('user_id', userId).maybeSingle();
  if (readError) return { ok: true };
  return { ok: true, row: data ? { reaction: data.reaction as ReactionKey | null, updatedAt: data.updated_at } : null };
}

/** The stored row; `undefined` when it could not be read (the save itself worked), `null` when there is no such row. */
async function messageAfter(messageId: string): Promise<GroupMessageRow | null | undefined> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from('group_messages').select(GROUP_MESSAGE_COLUMNS).eq('id', messageId).maybeSingle();
  return error ? undefined : data;
}

/** This server's clock, so the page can tell how far its own clock is off (the 15 minutes to edit are the server's). */
export async function getServerTime(): Promise<Outcome<{ now: string }>> {
  await requireCoach();
  return { ok: true, now: new Date().toISOString() };
}

/** Changes the words of your own message (15 minutes, words only). Returns the stored row. */
export async function editGroupMessage(messageId: string, body: string): Promise<Outcome<{ message?: GroupMessageRow }>> {
  const where = 'action:messages.editGroupMessage';
  await requireCoach();
  if (!isId(messageId) || typeof body !== 'string') return fail('request_invalid', where);
  const words = body.trim();
  if (words === '') return fail('message_empty', where);
  if (words.length > MESSAGE_BODY_MAX) return fail('message_too_long', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('edit_group_message', { p_message_id: messageId, p_body: words });
  if (error) return refused(error, 'message_edit_failed', where);
  const message = await messageAfter(messageId);
  // Saved: a read-back that failed shows the new words on screen anyway, and the screen reads the row again.
  if (message === undefined) return { ok: true };
  return message ? { ok: true, message } : fail('message_edit_failed', where);
}

/** Deletes your own message (for 2 days, archived group too). Returns the stored row. */
export async function deleteOwnGroupMessage(messageId: string): Promise<Outcome<{ message?: GroupMessageRow }>> {
  const where = 'action:messages.deleteOwnGroupMessage';
  await requireCoach();
  if (!isId(messageId)) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('delete_own_group_message', { p_message_id: messageId });
  if (error) return refused(error, 'message_delete_failed', where);
  const message = await messageAfter(messageId);
  if (message === undefined) return { ok: true };
  return message ? { ok: true, message } : fail('message_delete_failed', where);
}

export async function resolveChatReport(reportId: string, resolution: 'removed' | 'kept'): Promise<Outcome> {
  const where = 'action:messages.resolveChatReport';
  await requireCoach();
  if (!isId(reportId) || (resolution !== 'removed' && resolution !== 'kept')) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('resolve_chat_report', { p_report_id: reportId, p_resolution: resolution });
  return error ? refused(error, 'group_report_failed', where) : { ok: true };
}

/** `clientIds` null sends to every current client. `requestId` makes a retry of the same send a no-op. */
export async function sendBroadcast(input: {
  clientIds: string[] | null;
  body: string;
  requestId: string;
  showLabel: boolean;
}): Promise<Outcome<{ sent: number; skipped: number }>> {
  const where = 'action:messages.sendBroadcast';
  const { workspaceId } = await requireCoach();
  if (!isId(input?.requestId) || typeof input.body !== 'string') return fail('request_invalid', where);
  if (input.clientIds !== null) {
    if (!isIdList(input.clientIds, BROADCAST_MAX_RECIPIENTS)) return fail('request_invalid', where);
    const audience = broadcastAudienceProblem(input.clientIds.length);
    if (audience) return fail(audience, where);
  }
  const body = input.body.trim();
  if (body === '') return fail('message_empty', where);
  if (body.length > 4000) return fail('message_too_long', where);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('send_broadcast', {
    p_workspace_id: workspaceId,
    // null means everyone; the generated type has no nullable arguments.
    p_client_ids: input.clientIds as string[],
    p_body: body,
    p_client_req_id: input.requestId,
    p_show_label: input.showLabel === true,
  });
  if (error) return refused(error, 'broadcast_failed', where);
  const out = data as { sent?: number; skipped?: number } | null;
  return { ok: true, sent: out?.sent ?? 0, skipped: out?.skipped ?? 0 };
}
