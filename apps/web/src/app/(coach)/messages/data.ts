import { notFound } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { buildInbox, type InboxRow } from './model';
import type { ThreadMessage } from './thread';

type Db = SupabaseClient<Database>;
export type MessageInsert = Database['public']['Tables']['messages']['Insert'];

/**
 * The only columns a client may set when sending (the database gives the others no privilege: the sender is the
 * caller, the workspace comes from the conversation).
 */
export type NewMessage = Pick<MessageInsert, 'conversation_id' | 'body' | 'image_paths' | 'client_msg_id'>;

export const MESSAGE_COLUMNS = 'id, sender_id, body, image_paths, client_msg_id, created_at, edited_at, deleted_at';
export type MessageRow = Pick<Database['public']['Tables']['messages']['Row'], 'id' | 'sender_id' | 'body' | 'image_paths' | 'client_msg_id' | 'created_at' | 'edited_at' | 'deleted_at'>;

/** Only its sender can delete a private message. The row then holds words for older apps ("This message was deleted"),
    which are not the message's own: the thread draws its deleted line instead. */
export const toMessage = (r: MessageRow): ThreadMessage => ({
  id: r.id,
  senderId: r.sender_id,
  body: r.deleted_at ? '' : r.body,
  imagePaths: r.image_paths,
  clientMsgId: r.client_msg_id,
  createdAt: r.created_at,
  selfDeleted: Boolean(r.deleted_at),
  editedAt: r.edited_at,
  deletedAt: r.deleted_at,
});

/** The thread shows this many latest messages first; "Show earlier messages" loads another page. */
export const PAGE_SIZE = 100;

/** Messages of a conversation, newest first (so a page can be taken from the end). */
export async function loadMessages(supabase: Db, conversationId: string, before?: string): Promise<MessageRow[]> {
  let q = supabase
    .from('messages')
    .select(MESSAGE_COLUMNS)
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(PAGE_SIZE);
  // lte, not lt: messages sharing the page's oldest timestamp must not be skipped (the caller drops repeats).
  if (before) q = q.lte('created_at', before);
  const { data, error } = await q;
  if (error) throw new Error(`Could not load messages: ${error.message}`);
  return data;
}

/** Some of a conversation's messages by id (older ones on screen that may have changed while the page was away). */
export async function loadMessagesByIds(supabase: Db, conversationId: string, ids: string[]): Promise<MessageRow[]> {
  const { data, error } = await supabase.from('messages').select(MESSAGE_COLUMNS).eq('conversation_id', conversationId).in('id', ids);
  if (error) throw new Error(`Could not load messages: ${error.message}`);
  return data;
}

/** The other person's (the client's) last_read_at for a conversation, or null. */
export async function loadTheirRead(supabase: Db, conversationId: string, clientId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('conversation_reads')
    .select('last_read_at')
    .eq('conversation_id', conversationId)
    .eq('user_id', clientId)
    .maybeSingle();
  if (error) throw new Error(`Could not load read state: ${error.message}`);
  return data?.last_read_at ?? null;
}

type Latest = { body: string; imagePaths: string[]; senderId: string; deleted: boolean };

/**
 * Unread messages in the group chats. A failure counts as 0: it must not take the 1:1 badge down with it (and the
 * function is missing until the group chat migrations are deployed).
 */
async function loadGroupUnreadTotal(supabase: Db, workspaceId: string): Promise<number> {
  // The function counts every workspace the coach is in; the badge is for the one on screen.
  const [counts, groups] = await Promise.all([
    // Both exactly as loadGroupRows asks them: the messages page needs the two, and the same read in one page is made once.
    supabase.rpc('group_unread_counts', undefined, { get: true }),
    supabase.from('group_chats').select('id, name, last_message_at, archived_at').eq('workspace_id', workspaceId),
  ]);
  if (counts.error || groups.error) return 0;
  const mine = new Set(groups.data.map((g) => g.id));
  return (counts.data ?? []).reduce((n, r) => n + (mine.has(r.group_id) ? r.unread : 0), 0);
}

/**
 * Unread messages across the coach's current clients (the sidebar badge, loaded on every dashboard page). It uses
 * the same rule as the inbox rows (the other person's undeleted messages after my last read, current clients only);
 * the database function coach_inbox_unread answers with the total alone. Works with the server or browser client, in
 * one round trip: it runs on every page load.
 */
export async function loadUnreadTotal(supabase: Db, workspaceId: string): Promise<number> {
  const [groupUnread, counts] = await Promise.all([
    loadGroupUnreadTotal(supabase, workspaceId),
    supabase.rpc('coach_inbox_unread', { p_workspace: workspaceId }, { get: true }),
  ]);
  if (counts.error) throw new Error(`Could not count unread messages: ${counts.error.message}`);
  return groupUnread + counts.data;
}

/**
 * Every current client as an inbox row (server side), in one read: the database function coach_inbox gives each
 * client's conversation, its latest message and its unread count (20261229400900_coach_inbox_deleted.sql). It runs as
 * the caller, so the tables' own access rules apply.
 */
export async function loadInbox(supabase: Db, workspaceId: string, me: string): Promise<InboxRow[]> {
  const { data, error } = await supabase.rpc('coach_inbox', { p_workspace: workspaceId }, { get: true });
  if (error) throw new Error(`Could not load messages: ${error.message}`);
  // The generated types can't say it, but the conversation's and the latest message's columns are null without one.
  const rows = data as (Pick<(typeof data)[number], 'client_id' | 'unread'> & { [K in keyof (typeof data)[number]]: (typeof data)[number][K] | null })[];
  const conversations: { id: string; clientId: string; lastMessageAt: string | null }[] = [];
  const latest = new Map<string, Latest>();
  const unread = new Map<string, number>();
  for (const r of rows) {
    if (r.conversation_id === null) continue;
    conversations.push({ id: r.conversation_id, clientId: r.client_id, lastMessageAt: r.last_message_at });
    unread.set(r.conversation_id, r.unread);
    if (r.last_sender_id !== null) latest.set(r.conversation_id, { body: r.last_body ?? '', imagePaths: r.last_image_paths ?? [], senderId: r.last_sender_id, deleted: Boolean(r.last_deleted) });
  }
  return buildInbox({
    me,
    clients: rows.map((r) => ({ id: r.client_id, name: r.client_name || 'Client' })),
    conversations,
    latest,
    recent: new Map(),
    reads: new Map(),
    unreadOverride: unread,
  });
}

/** What a conversation page needs: the conversation (created on first use for a current client) and its latest messages. */
export async function loadThread(
  supabase: Db,
  workspaceId: string,
  me: string,
  client: { id: string; removedAt: string | null },
): Promise<{ conversationId: string | null; rows: MessageRow[]; theirReadAt: string | null }> {
  let conversationId: string | null;
  if (client.removedAt !== null) {
    // A past client can no longer be a conversation's other side, so nothing is created: read what exists.
    const { data, error } = await supabase
      .from('conversations')
      .select('id')
      .eq('workspace_id', workspaceId)
      .eq('client_id', client.id)
      .maybeSingle();
    if (error) throw new Error(`Could not load the conversation: ${error.message}`);
    conversationId = data?.id ?? null;
  } else {
    const { data, error } = await supabase.rpc('get_or_create_conversation', { p_client_id: client.id });
    // The client's account was deleted between loading the client and opening the conversation (a foreign key
    // violation on conversations.client_id): there is nothing to open, so the page is not found, not a server error.
    if (error?.code === '23503') notFound();
    if (error) throw new Error(`Could not open the conversation: ${error.message}`);
    conversationId = data;
  }
  if (!conversationId) return { conversationId: null, rows: [], theirReadAt: null };
  const [rows, theirReadAt] = await Promise.all([loadMessages(supabase, conversationId), loadTheirRead(supabase, conversationId, client.id)]);
  return { conversationId, rows, theirReadAt };
}
