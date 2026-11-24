import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';

/**
 * Tests only: a fake Supabase where every query answers one round after it is sent (a round = one trip to the
 * database) and which records, per table, the rounds it was asked in. `answers[table]` gives the reply's data
 * (default: no rows; a maybeSingle() query gets the first row or null). A select with `{ count: 'exact' }` also gets
 * the count of those rows. `fail` makes a table's reply an error.
 */
export function roundsDb(answers: Record<string, unknown[]> = {}, fail: Record<string, string> = {}) {
  let round = 0;
  const asked: Record<string, number[]> = {};
  const answer = (table: string, reply: unknown) => {
    const sent = round;
    (asked[table] ??= []).push(sent);
    return new Promise((resolve) =>
      setTimeout(() => {
        round = Math.max(round, sent + 1);
        resolve(reply);
      }, 0),
    );
  };
  const from = (table: string) => {
    let single = false;
    let counted = false;
    const q: Record<string, unknown> = {};
    for (const m of ['eq', 'neq', 'in', 'is', 'not', 'gt', 'gte', 'lt', 'lte', 'order', 'limit', 'range']) q[m] = () => q;
    q.select = (_columns: string, options?: { count?: string }) => ((counted = options?.count === 'exact'), q);
    q.maybeSingle = () => ((single = true), q);
    q.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => {
      const rows = answers[table] ?? [];
      const reply = fail[table]
        ? { data: null, error: { message: fail[table] }, count: null }
        : { data: single ? (rows[0] ?? null) : rows, error: null, count: counted ? rows.length : null };
      return answer(table, reply).then(ok, bad);
    };
    return q;
  };
  const rpc = (name: string) => answer(`rpc:${name}`, { data: [], error: null });
  return { db: { from, rpc } as unknown as SupabaseClient<Database>, asked, round: () => round };
}
