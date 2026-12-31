// Server calls for the Coach tab. RLS limits everything to the signed-in client's own conversation while they are
// still a client. Writes are the narrow message insert and mark_conversation_read; nothing else.
import { billingRefusal, CLIENT_PAUSED_MESSAGE, errorMessage, isAlreadyUploaded, isRateLimited, photoPaths, type Database } from '@caltracker/shared';
import { isPausedRefusal, reportPausedRefusal } from './access';
import { toCoachMessage, type CoachMessageRow } from './coach-chat-logic';
import type { GroupReactionRow } from './group-logic';
import { confirmPaused } from './access-check';
import { isSignedOutAnswer, isStorageSignedOut, isNetworkFailure } from './network-failure';
import { photoUri } from './outbox-files';
import { OutboxSendError, type OutboxEntry } from './outbox';
import { waitForWriter } from './writer-name';
import { hasSession } from './has-session';
import { requireMyId } from './me';
import { loadReactionRows } from './reactions-api';
import { supabase } from './supabase';
import { insertWithReply } from './reply-logic';

type MessageInsert = Database['public']['Tables']['messages']['Insert'];
/** The only columns a client may set when sending (the database gives the others no privilege). */
export type NewMessage = Pick<MessageInsert, 'conversation_id' | 'body' | 'image_paths' | 'client_msg_id'> & { reply_to_id?: string };
export type MessageRowLite = CoachMessageRow;

// edited_at and deleted_at came with the chat actions migration (private_reactions): it is live before this code ships
// (hard gate), or the thread would not load.
export const MESSAGE_COLUMNS = 'id, sender_id, body, image_paths, client_msg_id, created_at, edited_at, deleted_at, reply_to_id';
export const BUCKET = 'message-images';
/** Latest messages loaded for the thread and the unread badge. */
export const PAGE_SIZE = 100;
export const SIGNED_URL_SECONDS = 3600;

export const toMessage = toCoachMessage;

/** The reactions of these private messages; null when the read failed (see loadReactionRows). */
export const loadMessageReactions = (messageIds: readonly string[]): Promise<GroupReactionRow[] | null> => loadReactionRows('message_reactions', messageIds);

// The user id from supabase-js's auth events (me.ts): no extra session read per request; works without signal.
const myId = (): Promise<string> => requireMyId();

/** The conversation with my coach, created on first use. Null when I am not a client of anyone. */
export async function openConversation(): Promise<string | null> {
  const me = await myId();
  const { data, error } = await supabase.rpc('get_or_create_conversation', { p_client_id: me });
  if (error) {
    if (error.code === '42501') return null;
    throw new Error(`Could not open the conversation: ${error.message}`);
  }
  return data;
}

/** One message as stored now (after my own edit or delete); null when it can't be read. */
export async function loadMessage(messageId: string): Promise<MessageRowLite | null> {
  const { data, error } = await supabase.from('messages').select(MESSAGE_COLUMNS).eq('id', messageId).maybeSingle();
  return error ? null : data;
}

/** Messages of a conversation, newest first. */
export async function loadMessages(conversationId: string): Promise<MessageRowLite[]> {
  const { data, error } = await supabase
    .from('messages')
    .select(MESSAGE_COLUMNS)
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(PAGE_SIZE);
  if (error) throw new Error(`Could not load messages: ${error.message}`);
  return data;
}

/** Older messages than `before` (inclusive: the caller drops repeats), newest first. */
export async function loadEarlier(conversationId: string, before: string): Promise<MessageRowLite[]> {
  const { data, error } = await supabase
    .from('messages')
    .select(MESSAGE_COLUMNS)
    .eq('conversation_id', conversationId)
    .lte('created_at', before)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(PAGE_SIZE);
  if (error) throw new Error(`Could not load messages: ${error.message}`);
  return data;
}

/** last_read_at of each side: mine and the coach's. */
export async function loadReads(conversationId: string, me: string): Promise<{ mine: string | null; theirs: string | null }> {
  const { data, error } = await supabase
    .from('conversation_reads')
    .select('user_id, last_read_at')
    .eq('conversation_id', conversationId);
  if (error) throw new Error(`Could not load read state: ${error.message}`);
  return {
    mine: data.find((r) => r.user_id === me)?.last_read_at ?? null,
    theirs: data.find((r) => r.user_id !== me)?.last_read_at ?? null,
  };
}

export async function markRead(conversationId: string): Promise<void> {
  const { error } = await supabase.rpc('mark_conversation_read', { p_conversation_id: conversationId });
  if (error) throw new Error(`Could not mark read: ${error.message}`);
}

/** Reads a local file as bytes (a file:// URI from the photo picker or compressor). */
async function bytesOf(uri: string): Promise<ArrayBuffer> {
  const res = await fetch(uri);
  return res.arrayBuffer();
}

async function uploadPhoto(path: string, uri: string, contentType: string): Promise<void> {
  let body: ArrayBuffer;
  try {
    body = await bytesOf(uri);
  } catch {
    throw new OutboxSendError('photo', "Couldn't read the photo. Please choose it again.");
  }
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType, upsert: false });
  // A retry finds the photo already there: that is a success.
  if (error && !isAlreadyUploaded(error)) {
    // No signal (or a lost sign-in, HTTP 401) keeps the message "Sending…" (it goes out later); anything else needs a tap on Retry.
    if (isNetworkFailure(error) || isStorageSignedOut(error, await hasSession())) throw new OutboxSendError('network', error.message);
    // Coach billing: the coach paused this account. The photo waits like no signal (never dropped).
    if (isPausedRefusal(error)) {
      reportPausedRefusal();
      throw new OutboxSendError('network', CLIENT_PAUSED_MESSAGE);
    }
    // Storage refuses a paused client's upload without saying why: ask, and wait (auto-send) if that is the reason.
    if (await confirmPaused()) throw new OutboxSendError('network', CLIENT_PAUSED_MESSAGE);
    throw new OutboxSendError('photo', "Couldn't upload the photo. Please try again.");
  }
}

/**
 * Inserts the message. A send that hits the unique (sender, client_msg_id) is a repeat of an earlier try: the
 * stored row is read back instead. Throws OutboxSendError('network' | 'refused').
 */
export async function insertMessage(row: NewMessage, me: string): Promise<MessageRowLite> {
  // workspace_id is required by the generated Insert type, but a trigger copies it from the conversation (no client
  // has the privilege to set it), so the narrow row is cast.
  const { data, error, status } = await insertWithReply(row, (r) => supabase.from('messages').insert(r as MessageInsert).select(MESSAGE_COLUMNS).single());
  if (!error) return data;
  if (error.code === '23505') {
    const again = await supabase
      .from('messages')
      .select(MESSAGE_COLUMNS)
      .eq('sender_id', me)
      .eq('client_msg_id', row.client_msg_id as string)
      .single();
    if (!again.error) return again.data;
    if (isNetworkFailure(again.error) || isSignedOutAnswer(again.status)) throw new OutboxSendError('network', again.error.message);
    throw new OutboxSendError('refused', "Couldn't send. Please try again.");
  }
  if (isNetworkFailure(error) || isSignedOutAnswer(status)) throw new OutboxSendError('network', error.message);
  // The per-user message limit: a tap on Retry in a minute sends it.
  if (isRateLimited(error)) throw new OutboxSendError('refused', errorMessage('rate_limited'));
  // Coach billing (step 4): the coach paused this account. Never dropped: it waits like a message with no signal and
  // goes out once the account is active again; the paused screen shows straight away.
  if (billingRefusal(error) === 'client_paused') {
    reportPausedRefusal();
    throw new OutboxSendError('network', CLIENT_PAUSED_MESSAGE);
  }
  if (error.code === '42501') throw new OutboxSendError('refused', "You can't message your coach any more.");
  throw new OutboxSendError('refused', "Couldn't send. Please try again.");
}

/**
 * Uploads an entry's photos (full + thumbnail), then inserts the message. Safe to repeat. `writerHere`: the queue's
 * check that its writer is still the one signed in (send-as.ts), asked again before every file.
 */
export async function sendEntry(entry: OutboxEntry, workspaceId: string, writerHere: () => boolean = () => true): Promise<MessageRowLite> {
  const me = await myId().catch(() => {
    // A failed refresh leaves no user: nothing was refused yet, so it waits like no signal (a real sign-out is handled by the screens).
    throw new OutboxSendError('network', 'You are signed out. Sign in again.');
  });
  const imagePaths: string[] = [];
  for (const p of entry.photos) {
    const target = photoPaths(workspaceId, entry.conversationId, p.id, p.ext);
    const type = p.ext === 'webp' ? 'image/webp' : 'image/jpeg';
    try {
      // One file can take a minute on a slow line: nothing is even tried as someone else who signed in meanwhile.
      if (!writerHere()) throw waitForWriter();
      await uploadPhoto(target.full, photoUri(p.fullUri), type);
      if (!writerHere()) throw waitForWriter();
      await uploadPhoto(target.thumb, photoUri(p.thumbUri), type);
    } catch (e) {
      // A dropped connection stays 'network' (still Sending…); only a photo that will not upload becomes Didn't send.
      throw e instanceof OutboxSendError ? e : new OutboxSendError('photo', "Couldn't upload the photo. Please try again.");
    }
    imagePaths.push(target.full);
  }
  // The message row names no sender (the database fills in the caller): after a slow upload it must not go out as
  // someone else who signed in meanwhile, e.g. a coach of the same workspace. It waits for its writer.
  if (!writerHere()) throw waitForWriter();
  return insertMessage(
    { conversation_id: entry.conversationId, body: entry.body, image_paths: imagePaths, client_msg_id: entry.clientMsgId, ...(entry.replyToId ? { reply_to_id: entry.replyToId } : null) },
    me,
  );
}

export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
  if (error || !data) return {};
  const out: Record<string, string> = {};
  for (const item of data) if (item.path && item.signedUrl) out[item.path] = item.signedUrl;
  return out;
}

// The shared Realtime join (unique topic, token first); kept exported here for the chat.
export { subscribeChanges, type ChangeSpec } from './realtime';
