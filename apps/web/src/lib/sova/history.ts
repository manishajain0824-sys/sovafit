import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { readMessage, type ChatRow, type ChatToSave, type SavedMessage } from './saved-chat';

// Saved chats in the database, with the coach's own sign-in: row level security gives a coach only their own (plan 3.13).
// Nothing here sends a message or changes a client: it stores and deletes the coach's chats with Sova.

type Db = SupabaseClient<Database>;
export type SaveResult = 'saved' | 'gone' | 'client_gone' | 'full' | 'failed';
export type OpenedChat = { id: string; lastAt: string; tainted: boolean; clients: string[]; messages: SavedMessage[] };
export type ChatNotices = { dropped: number; clientRemoved: number };

export async function saveChat(supabase: Db, workspaceId: string, id: string, isNew: boolean, chat: ChatToSave): Promise<SaveResult> {
  try {
    const { error } = await supabase.rpc('assistant_save_chat', {
      p_workspace: workspaceId,
      p_thread: id,
      p_new: isNew,
      p_title: chat.title,
      p_note: chat.note,
      p_tainted: chat.tainted,
      p_clients: chat.clients,
      p_messages: chat.messages as Database['public']['Functions']['assistant_save_chat']['Args']['p_messages'],
    });
    if (!error) return 'saved';
    return error.message.includes('chat_gone') ? 'gone' : error.message.includes('client_gone') ? 'client_gone' : error.message.includes('chat_full') ? 'full' : 'failed';
  } catch {
    return 'failed';
  }
}

/** Null: they could not be read. */
export async function listChats(supabase: Db, workspaceId: string): Promise<ChatRow[] | null> {
  try {
    const { data, error } = await supabase.from('assistant_threads').select('id, title, note, last_at').eq('workspace_id', workspaceId).order('last_at', { ascending: false });
    return error ? null : data.map((t) => ({ id: t.id, title: t.title, note: t.note, lastAt: t.last_at }));
  } catch {
    return null;
  }
}

export async function openChat(supabase: Db, workspaceId: string, id: string): Promise<OpenedChat | 'gone' | 'failed'> {
  try {
    const { data, error } = await supabase
      .from('assistant_threads')
      .select('id, last_at, tainted, assistant_messages(id, role, text, card, seq), assistant_thread_clients(client_id)')
      .eq('workspace_id', workspaceId)
      .eq('id', id)
      .maybeSingle();
    if (error) return 'failed';
    if (!data) return 'gone';
    const messages = [...data.assistant_messages].sort((a, b) => a.seq - b.seq).flatMap((m) => readMessage(m) ?? []);
    return { id: data.id, lastAt: data.last_at, tainted: data.tainted, clients: data.assistant_thread_clients.map((c) => c.client_id), messages };
  } catch {
    return 'failed';
  }
}

/** One chat, or with no id every saved chat in this workspace. A chat already gone counts as deleted. */
export async function deleteChats(supabase: Db, workspaceId: string, id: string | null): Promise<boolean> {
  try {
    const all = supabase.from('assistant_threads').delete().eq('workspace_id', workspaceId);
    const { error } = await (id === null ? all : all.eq('id', id));
    return !error;
  } catch {
    return false;
  }
}

/** How many chats were dropped over 30, or went with a client, since the list was last opened. Asked once. */
export async function takeNotices(supabase: Db, workspaceId: string): Promise<ChatNotices> {
  try {
    const { data } = await supabase.rpc('assistant_take_chat_notices', { p_workspace: workspaceId });
    const d = data as { dropped?: unknown; client_removed?: unknown } | null;
    return { dropped: Number(d?.dropped) || 0, clientRemoved: Number(d?.client_removed) || 0 };
  } catch {
    return { dropped: 0, clientRemoved: 0 };
  }
}
