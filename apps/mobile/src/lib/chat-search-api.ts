// Search, Media and "open the chat at this message" for one chat: the client's group (group_messages) or their chat
// with their coach (messages). Row level security limits every read: a group member gets nothing from before they
// joined, after they were removed, or from someone they blocked; a client only their own coach chat. Deleted messages
// stay readable to members (the emptied "deleted" row), so every query here also asks for deleted_at is null, and the
// rows are checked again before they are shown (shownInSearch).
import { likePattern, shownInSearch, type MediaRow } from '@caltracker/shared';
import { supabase } from './supabase';

/** A group (its id) or the client's chat with their coach (the conversation id). */
export type ChatRef = { kind: 'group' | 'coach'; id: string };

export const SEARCH_PAGE = 30;
export const MEDIA_PAGE = 60;
/** Messages read on each side of the one a search opens. */
export const AROUND_PAGE = 50;
/** Photo messages read to count them for the info screen. */
const COUNT_ROWS = 1000;

type Answer<T> = { data: T | null; error: { message: string } | null };
/**
 * The few query steps used here. Both tables have these columns; the generated types can't express "one of two
 * tables" with a column named by the chat kind, so the builder is narrowed to this shape instead of using `any`.
 */
interface Query<T> extends PromiseLike<Answer<T[]>> {
  select(columns: string): Query<T>;
  eq(column: string, value: string): Query<T>;
  is(column: string, value: null): Query<T>;
  ilike(column: string, pattern: string): Query<T>;
  not(column: string, operator: string, value: string): Query<T>;
  order(column: string, opts: { ascending: boolean }): Query<T>;
  range(from: number, to: number): Query<T>;
  limit(n: number): Query<T>;
  lte(column: string, value: string): Query<T>;
  gt(column: string, value: string): Query<T>;
  maybeSingle(): PromiseLike<Answer<T>>;
}

function rowsOf<T>(chat: ChatRef, columns: string): Query<T> {
  const table = chat.kind === 'group' ? 'group_messages' : 'messages';
  const q = supabase.from(table) as unknown as Query<T>;
  return q.select(columns).eq(chat.kind === 'group' ? 'group_id' : 'conversation_id', chat.id);
}

function check<T>(answer: Answer<T>, what: string): T {
  if (answer.error || answer.data === null) throw new Error(`Could not ${what}: ${answer.error?.message ?? 'no answer'}`);
  return answer.data;
}

export type SearchRow = { id: string; sender_id: string; body: string; image_paths: string[]; created_at: string; deleted_at: string | null };

/** One page of messages whose words (photo captions too) hold the term, newest first. Throws when it can't be read. */
export async function searchChat(chat: ChatRef, term: string, offset: number): Promise<{ rows: SearchRow[]; more: boolean }> {
  const answer = await rowsOf<SearchRow>(chat, 'id, sender_id, body, image_paths, created_at, deleted_at')
    .is('deleted_at', null)
    .ilike('body', likePattern(term))
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    // One row more than a page: it says whether there is another page.
    .range(offset, offset + SEARCH_PAGE);
  const rows = check(answer, 'search the chat');
  return { rows: rows.slice(0, SEARCH_PAGE).filter(shownInSearch), more: rows.length > SEARCH_PAGE };
}

const MEDIA_COLUMNS = (chat: ChatRef) => `id, sender_id, body, image_paths, created_at, deleted_at${chat.kind === 'group' ? ', images_expired_at' : ''}`;

/** Messages with photos, newest first, before `before` (inclusive; the caller drops repeats). Group photos past 90 days are gone. */
export async function loadChatMedia(chat: ChatRef, before: string | null): Promise<{ rows: MediaRow[]; more: boolean }> {
  let q = rowsOf<MediaRow>(chat, MEDIA_COLUMNS(chat)).is('deleted_at', null);
  if (chat.kind === 'group') q = q.is('images_expired_at', null);
  q = q.not('image_paths', 'eq', '{}').order('created_at', { ascending: false }).order('id', { ascending: false });
  if (before) q = q.lte('created_at', before);
  const rows = check(await q.limit(MEDIA_PAGE + 1), 'load the photos');
  return { rows: rows.slice(0, MEDIA_PAGE), more: rows.length > MEDIA_PAGE };
}

/** How many photos the chat holds (for "Media 24 ›"); `more` when there are too many to count here. */
export async function chatMediaCount(chat: ChatRef): Promise<{ count: number; more: boolean }> {
  let q = rowsOf<{ image_paths: string[]; deleted_at: string | null; images_expired_at?: string | null }>(chat, `image_paths, deleted_at${chat.kind === 'group' ? ', images_expired_at' : ''}`).is('deleted_at', null);
  if (chat.kind === 'group') q = q.is('images_expired_at', null);
  const rows = check(await q.not('image_paths', 'eq', '{}').limit(COUNT_ROWS), 'count the photos');
  const count = rows.filter((r) => shownInSearch(r) && (r.images_expired_at ?? null) === null).reduce((n, r) => n + r.image_paths.length, 0);
  return { count, more: rows.length >= COUNT_ROWS };
}

/**
 * The messages around one message, newest first: it and up to a page before it, and up to a page after it. Null when
 * that message is deleted or can no longer be read (removed, blocked, left the group). Throws when a read fails.
 */
export async function loadAround<T extends object>(chat: ChatRef, messageId: string, columns: string): Promise<{ rows: T[]; olderMore: boolean; newerMore: boolean } | null> {
  const found = await rowsOf<{ id: string; created_at: string; deleted_at: string | null }>(chat, 'id, created_at, deleted_at').eq('id', messageId).maybeSingle();
  if (found.error) throw new Error(`Could not open the message: ${found.error.message}`);
  const target = found.data;
  if (!target || !shownInSearch(target)) return null;
  const [older, newer] = await Promise.all([
    rowsOf<T>(chat, columns).lte('created_at', target.created_at).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(AROUND_PAGE + 1),
    rowsOf<T>(chat, columns).gt('created_at', target.created_at).order('created_at', { ascending: true }).order('id', { ascending: true }).limit(AROUND_PAGE + 1),
  ]);
  const before = check(older, 'open the message');
  const after = check(newer, 'open the message');
  return {
    rows: [...after.slice(0, AROUND_PAGE).reverse(), ...before.slice(0, AROUND_PAGE)],
    olderMore: before.length > AROUND_PAGE,
    newerMore: after.length > AROUND_PAGE,
  };
}

/** Up to a page of messages after `after`, oldest first; `more` when the newest are still further on. */
export async function loadNewer<T extends object>(chat: ChatRef, after: string, columns: string): Promise<{ rows: T[]; more: boolean }> {
  const rows = check(await rowsOf<T>(chat, columns).gt('created_at', after).order('created_at', { ascending: true }).order('id', { ascending: true }).limit(AROUND_PAGE + 1), 'load newer messages');
  return { rows: rows.slice(0, AROUND_PAGE), more: rows.length > AROUND_PAGE };
}
