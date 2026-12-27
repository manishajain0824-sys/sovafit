import { describe, expect, it, vi } from 'vitest';
import { REACTION_PAGE, loadGroupReactions, loadMessageReactions } from './group-data';

const row = (i: number) => ({ message_id: `m${String(Math.floor(i / 7)).padStart(5, '0')}`, user_id: `u${String(i % 7).padStart(3, '0')}`, reaction: 'fire', updated_at: '2026-12-26T10:00:00Z' });
const all = (n: number) => Array.from({ length: n }, (_, i) => row(i));

/** A fake that serves a dataset the way the real query reads it: only still-on rows, ordered, keyset after the last row. */
function fake(data: ReturnType<typeof row>[], failAtPage = -1) {
  const calls: { not: unknown[]; or: string | null; order: string[]; limit: number }[] = [];
  const tables: string[] = [];
  const from = (table: string) => {
    tables.push(table);
    const call = { not: [] as unknown[], or: null as string | null, order: [] as string[], limit: 0 };
    calls.push(call);
    const chain: Record<string, unknown> = {
      select: () => chain,
      in: () => chain,
      not: (...a: unknown[]) => ((call.not = a), chain),
      order: (c: string) => (call.order.push(c), chain),
      or: (f: string) => ((call.or = f), chain),
      limit: (n: number) => ((call.limit = n), chain),
      then: (res: (v: unknown) => void) => {
        if (calls.length - 1 === failAtPage) return res({ data: null, error: { message: 'boom' } });
        let rows = data;
        const m = call.or?.match(/^message_id\.gt\.(.+),and\(message_id\.eq\.\1,user_id\.gt\.(.+)\)$/);
        if (m) rows = rows.filter((r) => r.message_id > m[1]! || (r.message_id === m[1] && r.user_id > m[2]!));
        return res({ data: rows.slice(0, call.limit), error: null });
      },
    };
    return chain;
  };
  return { db: { from } as never, calls, tables };
}

describe('loadGroupReactions', () => {
  it('reads only reactions still on, in a unique order', async () => {
    const { db, calls } = fake(all(3));
    await loadGroupReactions(db, ['m00000']);
    expect(calls[0]!.not).toEqual(['reaction', 'is', null]);
    expect(calls[0]!.order).toEqual(['message_id', 'user_id']);
    expect(calls[0]!.limit).toBe(REACTION_PAGE);
  });
  it('under a page: one request', async () => {
    const { db, calls } = fake(all(999));
    expect(await loadGroupReactions(db, ['x'])).toHaveLength(999);
    expect(calls).toHaveLength(1);
  });
  it('exactly one full page: asks once more, gets nothing, and returns every row once', async () => {
    const { db, calls } = fake(all(REACTION_PAGE));
    expect(await loadGroupReactions(db, ['x'])).toHaveLength(REACTION_PAGE);
    expect(calls).toHaveLength(2);
  });
  it('over 1000 rows: reads on until a short page, no row missing or doubled', async () => {
    const { db, calls } = fake(all(2345));
    const rows = await loadGroupReactions(db, ['x']);
    expect(rows).toHaveLength(2345);
    expect(new Set(rows.map((r) => `${r.message_id}/${r.user_id}`)).size).toBe(2345);
    expect(calls).toHaveLength(3);
    expect(calls[1]!.or).toMatch(/^message_id\.gt\./);
  });
  it('an error on any page is an error, never a partial list', async () => {
    const { db } = fake(all(2345), 1);
    await expect(loadGroupReactions(db, ['x'])).rejects.toThrow('Could not load reactions');
  });
  it('no messages: no request', async () => {
    const spy = vi.fn();
    expect(await loadGroupReactions({ from: spy } as never, [])).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('loadMessageReactions (a private chat)', () => {
  it('reads its own table, the same way: over 1000 rows in pages, none missing or doubled', async () => {
    const { db, calls, tables } = fake(all(1234));
    const rows = await loadMessageReactions(db, ['x']);
    expect(new Set(rows.map((r) => `${r.message_id}/${r.user_id}`)).size).toBe(1234);
    expect(calls).toHaveLength(2);
    expect(new Set(tables)).toEqual(new Set(['message_reactions']));
  });
});
