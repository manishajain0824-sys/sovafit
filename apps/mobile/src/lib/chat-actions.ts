// Reacting to, editing and deleting a chat message from the phone, for both chats (chat actions PR 9; plan
// chat-actions.md §2, §3, §6). Each is one database function that decides for itself (sender, 15 minutes, archived,
// deleted). Nothing is queued: with no connection the call fails and the screen goes back (rule J).
import { CLIENT_PAUSED_MESSAGE, errorMessage, isRateLimited, type ErrorCode, type ReactionKey } from '@caltracker/shared';
import { isPausedRefusal, reportPausedRefusal } from './access';
import { confirmPaused } from './access-check';
import { isNetworkFailure, isSignedOutAnswer } from './network-failure';
import { supabase } from './supabase';

export type ChatKind = 'group' | 'private';

/**
 * Why an action did not happen. `offline`: no answer (today's no-connection banner shows). `too_late`: the 15 minutes
 * to edit, or the 2 days to delete, are over. `gone`: the database says the message was deleted or removed meanwhile (the thread is read
 * again). `archived`: the group was archived meanwhile. `denied`: I am not allowed, and the database does not say the
 * message is gone (I left or was removed, I blocked its sender, or my account is paused): the thread is read again and
 * an edit stays open. `refused`: anything else. `message` says what to show.
 */
export type ActionFailure = 'offline' | 'too_late' | 'gone' | 'archived' | 'denied' | 'refused';

export class ChatActionError extends Error {
  constructor(
    readonly why: ActionFailure,
    message: string,
  ) {
    super(message);
    this.name = 'ChatActionError';
  }
}

/**
 * Reads a failed call. The words are fixed copy from the catalogue, never the server's own. `status` is the HTTP
 * status of the answer: with a sign-in that could not be refreshed the database answers 401 with "not allowed"
 * (42501), which is not a refusal of this action; it is read like no connection, as the send paths read it.
 */
export function toActionError(error: unknown, fallback: ErrorCode, status?: unknown): ChatActionError {
  if (error instanceof ChatActionError) return error;
  if (isNetworkFailure(error) || isSignedOutAnswer(status)) return new ChatActionError('offline', errorMessage(fallback));
  const e = (typeof error === 'object' && error !== null ? error : {}) as { code?: string; message?: string; hint?: string | null };
  if (e.hint === 'edit_too_late') return new ChatActionError('too_late', errorMessage('message_edit_too_late'));
  if (e.hint === 'delete_too_late') return new ChatActionError('too_late', errorMessage('message_delete_too_late'));
  // Only the database saying so: a plain "not allowed" also comes for a paused account or a group I am no longer in.
  if (e.hint === 'message_gone') return new ChatActionError('gone', errorMessage('message_gone'));
  if (e.hint === 'group_archived') return new ChatActionError('archived', errorMessage('group_archived'));
  if (isPausedRefusal(e)) return new ChatActionError('denied', CLIENT_PAUSED_MESSAGE);
  if (isRateLimited(e)) return new ChatActionError('refused', errorMessage('rate_limited'));
  if (e.code === '42501') return new ChatActionError('denied', errorMessage(fallback));
  return new ChatActionError('refused', errorMessage(fallback));
}

type Answer = { error: unknown; status?: unknown };

/**
 * A "not allowed" answer: the paused screen is told when that is the reason. A refusal that does not say why asks the
 * server (my_access), as sending does.
 */
async function denied(error: unknown, failure: ChatActionError): Promise<ChatActionError> {
  if (isPausedRefusal(error)) {
    reportPausedRefusal();
    return failure;
  }
  const paused = await confirmPaused().catch(() => false);
  return paused ? new ChatActionError('denied', CLIENT_PAUSED_MESSAGE) : failure;
}

/** A call that never answers (the request itself threw) is read like one that answered with an error. */
async function run(call: () => PromiseLike<Answer>, fallback: ErrorCode): Promise<void> {
  let answer: Answer;
  try {
    answer = await call();
  } catch (e) {
    throw toActionError(e, fallback);
  }
  if (!answer.error) return;
  const failure = toActionError(answer.error, fallback, answer.status);
  throw failure.why === 'denied' ? await denied(answer.error, failure) : failure;
}

/** One reaction a person and message; `reaction` null takes mine off. */
export function setReaction(chat: ChatKind, messageId: string, reaction: ReactionKey | null): Promise<void> {
  // The generated type has no null for the argument; null is how the database takes a reaction off.
  const args = { p_message_id: messageId, p_reaction: reaction as string };
  return run(() => (chat === 'group' ? supabase.rpc('set_group_reaction', args) : supabase.rpc('set_message_reaction', args)), 'message_react_failed');
}

/** New words for my own message, inside the 15 minutes (the server's clock decides). */
export function editMessage(chat: ChatKind, messageId: string, body: string): Promise<void> {
  const args = { p_message_id: messageId, p_body: body.trim() };
  return run(() => (chat === 'group' ? supabase.rpc('edit_group_message', args) : supabase.rpc('edit_message', args)), 'message_edit_failed');
}

/**
 * The private chat's delete: public.delete_own_message(p_message_id uuid) returns void, from chat actions PR 6
 * (20261229400700_private_delete.sql). The sender only; a repeat succeeds; anything the caller cannot see or did not
 * send, and a paused or removed client, is a plain 42501 (read as "denied" above). The row stays with deleted_at and
 * no photos, and its reactions go. The generated types hold it once PR 6 is in main (then the cast can go); PR 9
 * ships only after PR 6 is live.
 */
const PRIVATE_DELETE = 'delete_own_message' as 'delete_own_group_message';

/** Deletes my own message for everyone. A repeat succeeds. */
export function deleteOwnMessage(chat: ChatKind, messageId: string): Promise<void> {
  const args = { p_message_id: messageId };
  return run(() => supabase.rpc(chat === 'group' ? 'delete_own_group_message' : PRIVATE_DELETE, args), 'message_delete_failed');
}
