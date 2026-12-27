// The reactions of chat messages, for both chats: group_message_reactions and message_reactions have the same shape.
import { chunk, readAllPages } from './batch-logic';
import type { GroupReactionRow } from './group-logic';
import { supabase } from './supabase';

const REACTION_COLUMNS = 'message_id, user_id, reaction, updated_at';
/** As many ids as a page of messages holds, so one `.in()` list never makes the request URL too long. */
const IDS_PER_READ = 100;
/** Under the 1,000 rows the server returns at once (supabase/config.toml max_rows), so a full page means "ask again". */
const REACTION_PAGE_SIZE = 500;

/**
 * The reactions of these messages (RLS: only of messages I can see, never a blocked member's). Null when a read
 * failed: reactions are an extra, so the thread still opens and keeps the pills it had. Taken-off rows are left out,
 * and the rest is read in ordered pages: a busy page of 100 messages can hold more rows than one read returns.
 */
export async function loadReactionRows(
  table: 'group_message_reactions' | 'message_reactions',
  messageIds: readonly string[],
  sizes: { pageSize?: number; idsPerRead?: number } = {},
): Promise<GroupReactionRow[] | null> {
  const out: GroupReactionRow[] = [];
  for (const ids of chunk(messageIds, sizes.idsPerRead ?? IDS_PER_READ)) {
    const rows = await readAllPages(async (from, to) => {
      const { data, error } = await supabase
        .from(table)
        .select(REACTION_COLUMNS)
        .in('message_id', ids)
        .not('reaction', 'is', null)
        // One row a person and message (unique), so while nothing changes between two pages this order neither
        // repeats nor skips a row. A reaction put on or taken off in between shifts the rows after it by one: a
        // repeat is harmless (rows merge by person), a skipped row is missing until the next read or its next change.
        .order('message_id', { ascending: true })
        .order('user_id', { ascending: true })
        .range(from, to);
      return error ? null : data;
    }, sizes.pageSize ?? REACTION_PAGE_SIZE);
    if (!rows) return null;
    out.push(...rows);
  }
  return out;
}
