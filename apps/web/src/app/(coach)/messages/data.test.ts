import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { loadInbox, loadUnreadTotal, toMessage } from './data';

type Row = Record<string, unknown>;
/** `settledBefore`: how many queries had already returned when this one was sent (0 for the first round). */
type Call = { table: string; columns: string; head: boolean; settledBefore: number };

/** A tiny stand-in for the Supabase query builder: filters rows by eq/neq/gt, orders, limits, counts. */
function fakeDb(tables: Record<string, Row[]>) {
  const calls: Call[] = [];
  let settled = 0;
  const db = {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      let head = false;
      let count = false;
      let limit = Infinity;
      const q = {
        select(cols: string, opts?: { count?: string; head?: boolean }) {
          head = opts?.head === true;
          count = opts?.count === 'exact';
          calls.push({ table, columns: cols, head, settledBefore: settled });
          return q;
        },
        eq(col: string, v: unknown) {
          rows = rows.filter((r) => r[col] === v);
          return q;
        },
        neq(col: string, v: unknown) {
          rows = rows.filter((r) => r[col] !== v);
          return q;
        },
        gt(col: string, v: string) {
          rows = rows.filter((r) => Date.parse(r[col] as string) > Date.parse(v));
          return q;
        },
        is(col: string, v: null) {
          rows = rows.filter((r) => (r[col] ?? null) === v);
          return q;
        },
        in(col: string, vs: unknown[]) {
          rows = rows.filter((r) => vs.includes(r[col]));
          return q;
        },
        order(col: string, o: { ascending: boolean }) {
          rows.sort((a, b) => (Date.parse(a[col] as string) - Date.parse(b[col] as string)) * (o.ascending ? 1 : -1));
          return q;
        },
        limit(n: number) {
          limit = n;
          return q;
        },
        then(resolve: (v: unknown) => unknown) {
          const data = rows.slice(0, limit);
          settled++;
          return Promise.resolve(resolve({ data: head ? null : data, count: count ? rows.length : null, error: null }));
        },
      };
      return q;
    },
  };
  (db as Record<string, unknown>).rpc = (name: string) => {
    if (name !== 'group_unread_counts') throw new Error(`unexpected rpc ${name}`);
    return Promise.resolve(tables.group_unread ? { data: tables.group_unread, error: null } : { data: null, error: { message: 'no' } });
  };
  return { db: db as unknown as SupabaseClient<Database>, calls };
}

const ME = 'coach';
const WS = 'ws';
const t = (m: number) => new Date(Date.UTC(2026, 10, 5, 10, m)).toISOString();

function world() {
  return {
    workspace_members: [
      { workspace_id: WS, role: 'client', user_id: 'a' },
      { workspace_id: WS, role: 'client', user_id: 'b' },
    ],
    conversations: [
      { id: 'ca', workspace_id: WS, client_id: 'a', last_message_at: t(5) },
      { id: 'cb', workspace_id: WS, client_id: 'b', last_message_at: t(9) },
      // A past client: not a member any more.
      { id: 'cx', workspace_id: WS, client_id: 'gone', last_message_at: t(9) },
    ],
    conversation_reads: [{ conversation_id: 'ca', user_id: ME, last_read_at: t(3) }],
    profiles: [{ id: 'a', full_name: 'Ann A' }, { id: 'b', full_name: 'Bo B' }],
    messages: [
      { conversation_id: 'ca', workspace_id: WS, sender_id: 'a', body: 'old', image_paths: [], created_at: t(1) },
      { conversation_id: 'ca', workspace_id: WS, sender_id: 'a', body: 'new1', image_paths: [], created_at: t(4) },
      { conversation_id: 'ca', workspace_id: WS, sender_id: ME, body: 'mine', image_paths: [], created_at: t(5) },
      { conversation_id: 'cb', workspace_id: WS, sender_id: 'b', body: 'hi', image_paths: [], created_at: t(8) },
      { conversation_id: 'cb', workspace_id: WS, sender_id: 'b', body: 'there', image_paths: [], created_at: t(9) },
      { conversation_id: 'cx', workspace_id: WS, sender_id: 'gone', body: 'bye', image_paths: [], created_at: t(9) },
    ],
  };
}

describe('loadUnreadTotal (the sidebar badge)', () => {
  it('counts the clients\' unread messages and agrees with the inbox rows', async () => {
    const { db } = fakeDb(world());
    const badge = await loadUnreadTotal(db, WS, ME);
    const inbox = await loadInbox(db, WS, ME);
    // a: 1 after the read mark (the old one and my own do not count); b: 2 (never read); the past client: none.
    expect(badge).toBe(3);
    expect(inbox.reduce((n, r) => n + r.unread, 0)).toBe(badge);
  });

  it('never reads message bodies or photo paths, and never loads my own messages', async () => {
    const { db, calls } = fakeDb(world());
    await loadUnreadTotal(db, WS, ME);
    const messageReads = calls.filter((c) => c.table === 'messages');
    expect(messageReads.length).toBeGreaterThan(0);
    for (const c of messageReads) {
      expect(c.columns).not.toMatch(/body|image_paths/);
    }
    expect(messageReads[0]!.columns).toBe('conversation_id, sender_id, created_at, deleted_at');
  });

  it('leaves out a message its sender has deleted since, in the badge and in the inbox', async () => {
    const w = world();
    Object.assign(w.messages[4]!, { body: 'This message was deleted', deleted_at: t(10) });
    expect(await loadUnreadTotal(fakeDb(w).db, WS, ME)).toBe(2);
    const row = (await loadInbox(fakeDb(w).db, WS, ME)).find((r) => r.clientId === 'b')!;
    expect(row).toMatchObject({ unread: 1, preview: 'This message was deleted', lastFromMe: false });
  });

  it('leaves out deleted messages where the database counts (a window full of newer messages)', async () => {
    const w = world();
    const busy = Array.from({ length: 1000 }, (_, i) => ({ conversation_id: 'ca', workspace_id: WS, sender_id: 'a', body: 'x', image_paths: [], created_at: new Date(Date.UTC(2026, 10, 6, 0, 0, i)).toISOString() }));
    w.messages.push(...busy);
    Object.assign(w.messages[4]!, { deleted_at: t(10) });
    const { db, calls } = fakeDb(w);
    // a: 1001 unread; b: one of its two was deleted.
    expect(await loadUnreadTotal(db, WS, ME)).toBe(1002);
    // The API server drops the connection after a HEAD answer, so counts read one row instead.
    expect(calls.some((c) => c.head)).toBe(false);
    const row = (await loadInbox(fakeDb(w).db, WS, ME)).find((r) => r.clientId === 'b')!;
    expect(row).toMatchObject({ unread: 1, preview: 'This message was deleted' });
  });

  it('adds the unread group messages', async () => {
    const w = { ...world(), group_chats: [{ id: 'g1', workspace_id: WS }, { id: 'g2', workspace_id: WS }], group_unread: [{ group_id: 'g1', unread: 4 }, { group_id: 'g2', unread: 0 }] };
    expect(await loadUnreadTotal(fakeDb(w).db, WS, ME)).toBe(7);
  });

  it('counts group messages with no current clients too (an empty group the coaches post in)', async () => {
    const w = { ...world(), group_chats: [{ id: 'g1', workspace_id: WS }], group_unread: [{ group_id: 'g1', unread: 2 }] };
    w.workspace_members = [];
    expect(await loadUnreadTotal(fakeDb(w).db, WS, ME)).toBe(2);
  });

  it('counts the current workspace\'s groups only', async () => {
    const w = {
      ...world(),
      group_chats: [{ id: 'g1', workspace_id: WS }, { id: 'other', workspace_id: 'ws2' }],
      group_unread: [{ group_id: 'g1', unread: 1 }, { group_id: 'other', unread: 9 }],
    };
    expect(await loadUnreadTotal(fakeDb(w).db, WS, ME)).toBe(4);
  });

  it('is 0 with no current clients', async () => {
    const w = world();
    w.workspace_members = [];
    expect(await loadUnreadTotal(fakeDb(w).db, WS, ME)).toBe(0);
  });

  it('bounds the read to messages newer than the oldest read mark when every conversation has one', async () => {
    const w = world();
    w.conversation_reads.push({ conversation_id: 'cb', user_id: ME, last_read_at: t(8) });
    const { db } = fakeDb(w);
    // a: 1 (t4 after t3), b: 1 (t9 after t8).
    expect(await loadUnreadTotal(db, WS, ME)).toBe(2);
    expect((await loadInbox(db, WS, ME)).reduce((n, r) => n + r.unread, 0)).toBe(2);
  });

  it('needs one round of queries in a small workspace (it is on every page load)', async () => {
    const w = world();
    w.conversation_reads.push({ conversation_id: 'cb', user_id: ME, last_read_at: t(8) });
    const { db, calls } = fakeDb(w);
    expect(await loadUnreadTotal(db, WS, ME)).toBe(2);
    expect(calls.map((c) => c.settledBefore)).toEqual(calls.map(() => 0));
  });

  it('stays exact in a busy workspace where the quick look is full but most messages are already read', async () => {
    const w = world();
    w.conversation_reads.push({ conversation_id: 'cb', user_id: ME, last_read_at: t(8) });
    // 300 read messages from before both read marks.
    const old = Array.from({ length: 300 }, (_, i) => ({
      conversation_id: 'cb',
      workspace_id: WS,
      sender_id: 'b',
      body: '',
      image_paths: [],
      created_at: new Date(Date.UTC(2026, 10, 5, 9, 0, 0, i)).toISOString(),
    }));
    w.messages.push(...old);
    const { db } = fakeDb(w);
    // a: 1 (t4 after t3), b: 1 (t9 after t8); the old ones are read.
    expect(await loadUnreadTotal(db, WS, ME)).toBe(2);
  });

  it('counts exactly when the window is full, never undercounting', async () => {
    const w = world();
    const many = Array.from({ length: 1000 }, (_, i) => ({
      conversation_id: 'ca',
      workspace_id: WS,
      sender_id: 'a',
      body: '',
      image_paths: [],
      created_at: new Date(Date.UTC(2026, 10, 5, 11, 0, 0, i)).toISOString(),
    }));
    w.messages.push(...many);
    const { db } = fakeDb(w);
    // a: 1 + 1000 unread, b: 2.
    expect(await loadUnreadTotal(db, WS, ME)).toBe(1003);
  });
});

describe('toMessage', () => {
  const row = { id: 'm', sender_id: 'a', body: 'hi', image_paths: [], client_msg_id: 'c', created_at: t(1), edited_at: null, deleted_at: null };
  it('carries when it was edited', () => {
    expect(toMessage({ ...row, edited_at: t(2) })).toMatchObject({ body: 'hi', editedAt: t(2), deletedAt: null, selfDeleted: false });
  });
  it('a deleted one is a deleted line, without the words older apps show in its place', () => {
    expect(toMessage({ ...row, body: 'This message was deleted', deleted_at: t(3) })).toMatchObject({ body: '', selfDeleted: true, deletedAt: t(3) });
  });
});
