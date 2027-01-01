// The quotes of replies, read through the database functions (their row level security decides what comes back).
import { quoteFromRow, type ReplyQuote, type ReplyQuoteRow } from '@caltracker/shared';
import { supabase } from './supabase';

export type QuoteKind = 'message' | 'group_message';

/** The most ids the database answers in one call. */
const PER_CALL = 500;

/** By the reply's message id. Null when it could not be read (keep what is shown). */
export async function loadReplyQuotes(kind: QuoteKind, ids: readonly string[]): Promise<Record<string, ReplyQuote> | null> {
  const out: Record<string, ReplyQuote> = {};
  for (let at = 0; at < ids.length; at += PER_CALL) {
    const { data, error } = await supabase.rpc(`${kind}_reply_quotes`, { p_message_ids: ids.slice(at, at + PER_CALL) });
    if (error) return null;
    for (const row of (data ?? []) as ReplyQuoteRow[]) out[row.message_id] = quoteFromRow(row);
  }
  return out;
}
