'use server';

import { MESSAGE_BODY_MAX, MESSAGE_REACTION_KEYS, groupRefusal, type ReactionKey } from '@caltracker/shared';
import { fail, failFor, type ActionFailure } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { MESSAGE_COLUMNS, type MessageInsert, type MessageRow, type NewMessage } from './data';

// Every action starts with requireCoach(). The database does the real authorization: RLS lets a coach post only to a
// conversation of a current client of their workspace, the sender is always the caller, and mark_conversation_read
// refuses (42501) anyone who can't read the conversation.

export type Outcome<T extends object = object> = ({ ok: true } & T) | ActionFailure;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Sends a message. Photos are already in storage under `imagePaths`. A repeat of the same `clientMsgId` (a retry)
 * returns the message that was stored the first time.
 */
export async function sendMessage(input: NewMessage): Promise<Outcome<{ message: MessageRow }>> {
  const { userId } = await requireCoach();
  if (typeof input?.body !== 'string' || !Array.isArray(input.image_paths)) return fail('request_invalid', 'action:messages.sendMessage');
  if (typeof input.conversation_id !== 'string' || !UUID.test(input.conversation_id)) return fail('request_invalid', 'action:messages.sendMessage');
  if (typeof input.client_msg_id !== 'string' || !UUID.test(input.client_msg_id)) return fail('request_invalid', 'action:messages.sendMessage');
  if (input.body.length > 4000) return fail('message_too_long', 'action:messages.sendMessage');
  if (input.image_paths.length > 4) return fail('message_too_many_photos', 'action:messages.sendMessage');
  if (input.body.trim() === '' && input.image_paths.length === 0) return fail('message_empty', 'action:messages.sendMessage');

  const supabase = await createServerSupabase();
  // Only the four columns the database allows; anything else in `input` is dropped.
  const row: NewMessage = {
    conversation_id: input.conversation_id,
    body: input.body,
    image_paths: input.image_paths,
    client_msg_id: input.client_msg_id,
  };
  // workspace_id is required by the generated Insert type, but a trigger copies it from the conversation (no client
  // has the privilege to set it), so the narrow row is cast.
  const { data, error } = await supabase.from('messages').insert(row as MessageInsert).select(MESSAGE_COLUMNS).single();
  if (!error) return { ok: true, message: data };

  if (error.code === '23505') {
    // Already stored by an earlier try of this send.
    const again = await supabase
      .from('messages')
      .select(MESSAGE_COLUMNS)
      .eq('sender_id', userId)
      .eq('client_msg_id', input.client_msg_id)
      .single();
    if (!again.error) return { ok: true, message: again.data };
    return fail('message_send_failed', 'action:messages.sendMessage');
  }
  if (error.code === '42501') return fail('message_not_client', 'action:messages.sendMessage');
  return failFor(error, 'message_send_failed', 'action:messages.sendMessage');
}

/** The coach has read the conversation up to now. */
export async function markRead(conversationId: string): Promise<Outcome> {
  await requireCoach();
  if (!UUID.test(conversationId)) return fail('request_invalid', 'action:messages.markRead');
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('mark_conversation_read', { p_conversation_id: conversationId });
  return error ? fail('message_read_failed', 'action:messages.markRead') : { ok: true };
}

// Reactions, edit and delete of a private message. Each is one database function that decides for itself (sender,
// 15 minutes, deleted, paused); a refusal comes back as a hint. Nothing here is queued: with no connection the call
// fails and the screen goes back. (The group chat's twins are in group-actions.ts.)

type DbError = { code?: string | null; message?: string | null; hint?: string | null };

function refused(error: DbError, fallback: Parameters<typeof fail>[0], where: string): ActionFailure {
  // The private functions use the same hints as the group ones.
  const named = groupRefusal(error);
  if (named) return fail(named, where);
  if (error.code === '42501') return fail('message_not_client', where);
  return failFor(error, fallback, where);
}

/** The stored row; `undefined` when it could not be read (the save itself worked), `null` when there is no such row. */
async function messageAfter(messageId: string): Promise<MessageRow | null | undefined> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from('messages').select(MESSAGE_COLUMNS).eq('id', messageId).maybeSingle();
  return error ? undefined : data;
}

/** `reaction` null takes your reaction off. */
export async function setMessageReaction(messageId: string, reaction: ReactionKey | null): Promise<Outcome<{ row?: { reaction: ReactionKey | null; updatedAt: string } | null }>> {
  const where = 'action:messages.setMessageReaction';
  const { userId } = await requireCoach();
  if (typeof messageId !== 'string' || !UUID.test(messageId) || (reaction !== null && !MESSAGE_REACTION_KEYS.includes(reaction))) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  // The generated type has no null; null takes the reaction off.
  const { error } = await supabase.rpc('set_message_reaction', { p_message_id: messageId, p_reaction: reaction as string });
  if (error) return refused(error, 'message_react_failed', where);
  // The stored row wins over what the screen guessed. A failed read-back leaves `row` out (the screen keeps its guess),
  // which is not the same as `row: null` (no row stored).
  const { data, error: readError } = await supabase.from('message_reactions').select('reaction, updated_at').eq('message_id', messageId).eq('user_id', userId).maybeSingle();
  if (readError) return { ok: true };
  return { ok: true, row: data ? { reaction: data.reaction as ReactionKey | null, updatedAt: data.updated_at } : null };
}

/** Changes the words of your own message (15 minutes, words only). Returns the stored row. */
export async function editMessage(messageId: string, body: string): Promise<Outcome<{ message?: MessageRow }>> {
  const where = 'action:messages.editMessage';
  await requireCoach();
  if (typeof messageId !== 'string' || !UUID.test(messageId) || typeof body !== 'string') return fail('request_invalid', where);
  const words = body.trim();
  if (words === '') return fail('message_empty', where);
  if (words.length > MESSAGE_BODY_MAX) return fail('message_too_long', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('edit_message', { p_message_id: messageId, p_body: words });
  if (error) return refused(error, 'message_edit_failed', where);
  const message = await messageAfter(messageId);
  // Saved: a read-back that failed shows the new words on screen anyway, and the screen reads the row again.
  if (message === undefined) return { ok: true };
  return message ? { ok: true, message } : fail('message_edit_failed', where);
}

/** Deletes your own message (for 2 days, and in a paused or past client's chat too). Returns the stored row. */
export async function deleteOwnMessage(messageId: string): Promise<Outcome<{ message?: MessageRow }>> {
  const where = 'action:messages.deleteOwnMessage';
  await requireCoach();
  if (typeof messageId !== 'string' || !UUID.test(messageId)) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('delete_own_message', { p_message_id: messageId });
  // Only the 2 days are named: any other refusal is the plain delete failure (see the test).
  if (error) return groupRefusal(error) === 'message_delete_too_late' ? fail('message_delete_too_late', where) : failFor(error, 'message_delete_failed', where);
  const message = await messageAfter(messageId);
  if (message === undefined) return { ok: true };
  return message ? { ok: true, message } : fail('message_delete_failed', where);
}
