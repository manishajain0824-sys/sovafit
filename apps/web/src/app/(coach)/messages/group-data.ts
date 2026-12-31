import type { SupabaseClient } from '@supabase/supabase-js';
import { isReactionKey, type Database, type DeletedBy } from '@caltracker/shared';
import type { ReactionEntry, ThreadMessage } from './thread';
import { buildGroupRows, type GroupRow } from './model';
import { PAGE_SIZE } from './data';

type Db = SupabaseClient<Database>;

export const GROUP_MESSAGE_COLUMNS = 'id, sender_id, body, image_paths, client_msg_id, created_at, edited_at, deleted_at, deleted_by, images_expired_at';
export type GroupMessageRow = Pick<
  Database['public']['Tables']['group_messages']['Row'],
  'id' | 'sender_id' | 'body' | 'image_paths' | 'client_msg_id' | 'created_at' | 'edited_at' | 'deleted_at' | 'deleted_by' | 'images_expired_at'
>;

/** Who deleted a row: its sender (also a coach deleting their own), or a coach removing someone else's. */
export const deletedByOf = (r: { deleted_at: string | null; deleted_by: string | null; sender_id: string }): DeletedBy | null =>
  r.deleted_at === null ? null : r.deleted_by === r.sender_id ? 'sender' : 'coach';

export const toGroupMessage = (r: GroupMessageRow): ThreadMessage => {
  const by = deletedByOf(r);
  return {
    id: r.id,
    senderId: r.sender_id,
    body: r.body,
    imagePaths: r.image_paths,
    clientMsgId: r.client_msg_id,
    createdAt: r.created_at,
    removed: by === 'coach',
    selfDeleted: by === 'sender',
    expired: r.images_expired_at !== null,
    editedAt: r.edited_at,
    deletedAt: r.deleted_at,
  };
};

export const REACTION_COLUMNS = 'message_id, user_id, reaction, updated_at';
export type ReactionRow = Pick<Database['public']['Tables']['group_message_reactions']['Row'], 'message_id' | 'user_id' | 'reaction' | 'updated_at'>;

/** A stored or live reaction row as the thread keeps it; a null or unknown reaction is not a reaction (taken off). */
export const toReactionEntry = (r: ReactionRow, nameOf: (userId: string) => string): ReactionEntry | null =>
  typeof r.message_id === 'string' && typeof r.user_id === 'string'
    ? { messageId: r.message_id, userId: r.user_id, reaction: isReactionKey(r.reaction) ? r.reaction : null, updatedAt: r.updated_at, name: nameOf(r.user_id) }
    : null;

/** The API answers at most 1000 rows to one request, so reactions are read in pages of this size. */
export const REACTION_PAGE = 1000;

/**
 * The reactions still on, on some messages (the database only shows those the viewer may see). A taken-off reaction
 * (null) is not read: the thread drops what it holds for a person who is no longer in the answer. Pages are in
 * (message_id, user_id) order, which is unique, and each starts after the last row of the one before, until a short
 * page. An error on any page throws: a partial list would show wrong counts.
 */
async function pagedReactions(supabase: Db, table: 'group_message_reactions' | 'message_reactions', messageIds: string[]): Promise<ReactionRow[]> {
  if (messageIds.length === 0) return [];
  const out: ReactionRow[] = [];
  for (;;) {
    let q = supabase
      // Both tables have these four columns; one name keeps the query's type simple.
      .from(table as 'group_message_reactions')
      .select(REACTION_COLUMNS)
      .in('message_id', messageIds)
      .not('reaction', 'is', null)
      .order('message_id', { ascending: true })
      .order('user_id', { ascending: true })
      .limit(REACTION_PAGE);
    const last = out.at(-1);
    if (last) q = q.or(`message_id.gt.${last.message_id},and(message_id.eq.${last.message_id},user_id.gt.${last.user_id})`);
    const { data, error } = await q;
    if (error) throw new Error(`Could not load reactions: ${error.message}`);
    out.push(...data);
    if (data.length < REACTION_PAGE) return out;
  }
}

export const loadGroupReactions = (supabase: Db, messageIds: string[]) => pagedReactions(supabase, 'group_message_reactions', messageIds);
/** The same for a private chat. */
export const loadMessageReactions = (supabase: Db, messageIds: string[]) => pagedReactions(supabase, 'message_reactions', messageIds);

/** A group's messages, newest first (a page from the end, like the 1:1 thread). */
export async function loadGroupMessages(supabase: Db, groupId: string, before?: string): Promise<GroupMessageRow[]> {
  let q = supabase
    .from('group_messages')
    .select(GROUP_MESSAGE_COLUMNS)
    .eq('group_id', groupId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(PAGE_SIZE);
  if (before) q = q.lte('created_at', before);
  const { data, error } = await q;
  if (error) throw new Error(`Could not load messages: ${error.message}`);
  return data;
}

/** Some of a group's messages by id (older ones on screen that may have changed while the page was away). */
export async function loadGroupMessagesByIds(supabase: Db, groupId: string, ids: string[]): Promise<GroupMessageRow[]> {
  const { data, error } = await supabase.from('group_messages').select(GROUP_MESSAGE_COLUMNS).eq('group_id', groupId).in('id', ids);
  if (error) throw new Error(`Could not load messages: ${error.message}`);
  return data;
}

/** The workspace's groups as inbox rows (at most 50 live ones, so one small preview query each is fine). */
export async function loadGroupRows(supabase: Db, workspaceId: string, me: string): Promise<GroupRow[]> {
  const [groups, counts] = await Promise.all([
    supabase.from('group_chats').select('id, name, last_message_at, archived_at').eq('workspace_id', workspaceId),
    // A stable function, so a GET: the server client retries a read once after a gateway error (retry-fetch.ts).
    supabase.rpc('group_unread_counts', undefined, { get: true }),
  ]);
  if (groups.error) throw new Error(`Could not load groups: ${groups.error.message}`);
  if (counts.error) throw new Error(`Could not load groups: ${counts.error.message}`);
  const latest = new Map<string, { body: string; imagePaths: string[]; senderId: string; deleted: DeletedBy | null }>();
  await Promise.all(
    groups.data
      .filter((g) => g.last_message_at !== null)
      .map(async (g) => {
        const { data, error } = await supabase
          .from('group_messages')
          .select('body, image_paths, sender_id, deleted_at, deleted_by')
          .eq('group_id', g.id)
          .order('created_at', { ascending: false })
          .limit(1);
        if (error) throw new Error(`Could not load messages: ${error.message}`);
        const m = data[0];
        if (m) latest.set(g.id, { body: m.body, imagePaths: m.image_paths, senderId: m.sender_id, deleted: deletedByOf(m) });
      }),
  );
  return buildGroupRows({
    me,
    groups: groups.data.map((g) => ({ id: g.id, name: g.name, lastMessageAt: g.last_message_at, archivedAt: g.archived_at })),
    latest,
    unread: new Map(counts.data.map((c) => [c.group_id, c.unread])),
  });
}

/** How many reports from group chats are waiting. */
export async function loadOpenChatReportCount(supabase: Db, workspaceId: string): Promise<number> {
  const { count, error } = await supabase
    .from('chat_reports')
    .select('id', { count: 'exact' })
    .limit(1)
    .eq('workspace_id', workspaceId)
    .is('resolved_at', null);
  if (error) throw new Error(`Could not load reports: ${error.message}`);
  return count ?? 0;
}

/** The workspace's current clients with their names, by name. */
export async function loadClientNames(supabase: Db, workspaceId: string): Promise<{ id: string; name: string }[]> {
  const members = await supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client');
  if (members.error) throw new Error(`Could not load clients: ${members.error.message}`);
  const ids = members.data.map((m) => m.user_id);
  const profiles = ids.length ? await supabase.from('profiles').select('id, full_name').in('id', ids) : { data: [], error: null };
  if (profiles.error) throw new Error(`Could not load client names: ${profiles.error.message}`);
  const nameOf = new Map(profiles.data.map((p) => [p.id, p.full_name]));
  return ids.map((id) => ({ id, name: nameOf.get(id) || 'Client' })).sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}

export type GroupDetail = {
  id: string;
  workspaceId: string;
  name: string;
  archived: boolean;
  /** Stored path of the group's icon in group-chat-icons, or null. */
  iconPath: string | null;
  /** Current clients in the group. */
  members: { id: string; name: string; admin: boolean }[];
  /** Current clients who are not in it (to add). */
  others: { id: string; name: string }[];
  /** Display names of everyone whose messages may show (coaches, members, past members), by user id. */
  senderNames: Record<string, string>;
  rows: GroupMessageRow[];
};

/** Everything a group's page needs, or null when the coach has no such group. */
export async function loadGroupDetail(supabase: Db, workspaceId: string, groupId: string): Promise<GroupDetail | null> {
  const group = await supabase.from('group_chats').select('id, name, archived_at, icon_path').eq('workspace_id', workspaceId).eq('id', groupId).maybeSingle();
  if (group.error) throw new Error(`Could not load the group: ${group.error.message}`);
  if (!group.data) return null;
  const [profiles, clients, rows] = await Promise.all([
    supabase.rpc('group_member_profiles', { p_group_id: groupId }),
    loadClientNames(supabase, workspaceId),
    loadGroupMessages(supabase, groupId),
  ]);
  if (profiles.error) throw new Error(`Could not load members: ${profiles.error.message}`);
  const fullName = new Map(clients.map((c) => [c.id, c.name]));
  const admins = new Set(profiles.data.filter((p) => p.role === 'admin').map((p) => p.user_id));
  const inGroup = new Set(profiles.data.filter((p) => p.role === 'client' || p.role === 'admin').map((p) => p.user_id));
  const senderNames: Record<string, string> = {};
  for (const p of profiles.data) if (p.display_name) senderNames[p.user_id] = p.display_name;
  for (const c of clients) senderNames[c.id] = c.name;
  return {
    id: group.data.id,
    workspaceId,
    name: group.data.name,
    archived: group.data.archived_at !== null,
    iconPath: group.data.icon_path,
    members: [...inGroup].map((id) => ({ id, name: fullName.get(id) ?? senderNames[id] ?? 'Client', admin: admins.has(id) })).sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })),
    others: clients.filter((c) => !inGroup.has(c.id)),
    senderNames,
    rows,
  };
}
