import { beforeEach, describe, expect, it, vi } from 'vitest';

// The paged read of chat reactions against a fake table that answers like PostgREST: filter, order, then the range.
type Row = { message_id: string; user_id: string; reaction: string | null; updated_at: string };
const db = vi.hoisted(() => ({
  rows: [] as { message_id: string; user_id: string; reaction: string | null; updated_at: string }[],
  calls: [] as { table: string; columns: string; ids: string[]; notNull: boolean; order: string[]; from: number; to: number }[],
  failAt: null as number | null,
}));
vi.mock('./supabase', () => ({
  supabase: {
    from: (table: string) => {
      const call = { table, columns: '', ids: [] as string[], notNull: false, order: [] as string[], from: 0, to: 0 };
      const chain = {
        select: (columns: string) => ((call.columns = columns), chain),
        in: (_column: string, ids: string[]) => ((call.ids = ids), chain),
        not: (column: string, op: string, value: null) => ((call.notNull = column === 'reaction' && op === 'is' && value === null), chain),
        order: (column: string) => (call.order.push(column), chain),
        range: (from: number, to: number) => {
          Object.assign(call, { from, to });
          db.calls.push(call);
          if (db.failAt === db.calls.length) return Promise.resolve({ data: null, error: { message: 'no signal' } });
          const hit = db.rows
            .filter((r) => call.ids.includes(r.message_id) && (!call.notNull || r.reaction !== null))
            .sort((a, b) => a.message_id.localeCompare(b.message_id) || a.user_id.localeCompare(b.user_id));
          return Promise.resolve({ data: hit.slice(from, to + 1), error: null });
        },
      };
      return chain;
    },
  },
}));

const { loadReactionRows } = await import('./reactions-api');

const row = (message_id: string, user_id: string, reaction: string | null = 'heart'): Row => ({ message_id, user_id, reaction, updated_at: '2026-12-26T10:00:00Z' });
const key = (r: Row) => `${r.message_id}:${r.user_id}`;

beforeEach(() => {
  db.rows = [];
  db.calls = [];
  db.failAt = null;
});

describe('loadReactionRows', () => {
  it('reads one table, only these messages, never a taken-off reaction, in a fixed order', async () => {
    db.rows = [row('m2', 'b'), row('m1', 'a'), row('m1', 'b', null), row('other', 'a')];
    const out = await loadReactionRows('message_reactions', ['m1', 'm2']);
    expect(out?.map(key)).toEqual(['m1:a', 'm2:b']);
    expect(db.calls).toHaveLength(1);
    expect(db.calls[0]).toMatchObject({ table: 'message_reactions', columns: 'message_id, user_id, reaction, updated_at', ids: ['m1', 'm2'], notNull: true, order: ['message_id', 'user_id'], from: 0 });
  });

  it('asks again while a page comes back full, and returns every row once', async () => {
    db.rows = ['a', 'b', 'c', 'd', 'e'].map((u) => row('m1', u));
    const out = await loadReactionRows('group_message_reactions', ['m1'], { pageSize: 2 });
    expect(out?.map(key)).toEqual(['m1:a', 'm1:b', 'm1:c', 'm1:d', 'm1:e']);
    expect(db.calls.map((c) => [c.from, c.to])).toEqual([[0, 1], [2, 3], [4, 5]]);
    expect(db.calls.every((c) => c.table === 'group_message_reactions')).toBe(true);
  });

  it('a last page that is exactly full costs one more (empty) read', async () => {
    db.rows = ['a', 'b'].map((u) => row('m1', u));
    expect((await loadReactionRows('message_reactions', ['m1'], { pageSize: 2 }))?.length).toBe(2);
    expect(db.calls.map((c) => [c.from, c.to])).toEqual([[0, 1], [2, 3]]);
  });

  it('splits a long list of messages so no request names more than a page of ids', async () => {
    const ids = Array.from({ length: 5 }, (_, i) => `m${i}`);
    db.rows = ids.map((id) => row(id, 'a'));
    const out = await loadReactionRows('message_reactions', ids, { idsPerRead: 2 });
    expect(out?.map(key)).toEqual(ids.map((id) => `${id}:a`));
    expect(db.calls.map((c) => c.ids)).toEqual([['m0', 'm1'], ['m2', 'm3'], ['m4']]);
  });

  it('is null when any page fails (the caller keeps the pills it has), also a later page', async () => {
    db.rows = ['a', 'b', 'c'].map((u) => row('m1', u));
    db.failAt = 2;
    expect(await loadReactionRows('message_reactions', ['m1'], { pageSize: 2 })).toBeNull();
  });

  it('asks nothing for no messages', async () => {
    expect(await loadReactionRows('message_reactions', [])).toEqual([]);
    expect(db.calls).toHaveLength(0);
  });
});
