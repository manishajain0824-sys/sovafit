import type { ChatRow } from './coach-tab';

export type RunFlags = { first: boolean; last: boolean };

/**
 * For each message row, whether it is the first and the last bubble of one person's run (names, initials, spacing and
 * the small corner). `rows` are newest first, as buildChatRows gives them; a day line or a comment ends a run. A row
 * still being sent has no sender yet: it is mine.
 */
export function chatRuns(rows: readonly ChatRow[], me: string): Map<string, RunFlags> {
  const senderOf = (r: ChatRow | undefined) => (r?.kind === 'message' ? ('senderId' in r.item ? r.item.senderId : me) : null);
  const out = new Map<string, RunFlags>();
  rows.forEach((r, i) => {
    const sender = senderOf(r);
    if (sender === null) return;
    out.set(r.key, { first: senderOf(rows[i + 1]) !== sender, last: senderOf(rows[i - 1]) !== sender });
  });
  return out;
}
