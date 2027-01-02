import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { loadInbox, loadUnreadTotal, toMessage } from './data';

type Row = Record<string, unknown>;
/** `settledBefore`: how many queries had already returned when this one was sent (0 for the first round). */
type Call = { table: string; columns: string; head: boolean; settledBefore: number };

/** What the database function coach_inbox answers for these rows, and coach_inbox_unread their total (supabase/tests/coach_inbox.test.sql proves the real one). */
function coachInbox(tables: Record<string, Row[]>, ws: unknown): Row[] {
  const of = (name: string) => tables[name] ?? [];
  return of('workspace_members')
    .filter((w) => w.workspace_id === ws && w.role === 'client')
    .map((w) => {
      const c = of('conversations').find((x) => x.workspace_id === ws && x.client_id === w.user_id);
      const read = of('conversation_reads').find((x) => c && x.conversation_id === c.id && x.user_id === ME);
      const all = of('messages').filter((m) => c && m.conversation_id === c.id);
      const last = [...all].sort((a, b) => Date.parse(b.created_at as string) - Date.parse(a.created_at as string))[0];
      return {
        client_id: w.user_id,
        client_name: of('profiles').find((p) => p.id === w.user_id)?.full_name ?? null,
        conversation_id: c?.id ?? null,
        last_message_at: c?.last_message_at ?? null,
        last_body: last?.body ?? null,
        last_image_paths: last?.image_paths ?? null,
        last_sender_id: last?.sender_id ?? null,
        last_deleted: Boolean(last?.deleted_at),
        unread: all.filter((m) => m.sender_id !== ME && !m.deleted_at && (!read || Date.parse(m.created_at as string) > Date.parse(read.last_read_at as string))).length,
      };
    });
}

/**
 * A tiny stand-in for the Supabase query builder: filters rows by eq/neq/gt, orders, limits, counts. `inbox`: the database
 * has coach_inbox, doesn't have it (a database older than 20261229400900), or it fails.
 */
function fakeDb(tables: Record<string, Row[]>, inbox: 'there' | 'missing' | 'broken' = 'there') {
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
  const rpcs: { name: string; get: boolean }[] = [];
  (db as Record<string, unknown>).rpc = (name: string, args?: Row, opts?: { get?: boolean }) => {
    rpcs.push({ name, get: opts?.get === true });
    if (name === 'coach_inbox' || name === 'coach_inbox_unread') {
      const rows = coachInbox(tables, args?.p_workspace);
      if (inbox === 'there') return Promise.resolve({ data: name === 'coach_inbox' ? rows : rows.reduce((n, r) => n + (r.unread as number), 0), error: null });
      return Promise.resolve({ data: null, error: inbox === 'missing' ? { code: 'PGRST202', message: 'no function' } : { code: '57014', message: 'too slow' } });
    }
    if (name !== 'group_unread_counts') throw new Error(`unexpected rpc ${name}`);
    return Promise.resolve(tables.group_unread ? { data: tables.group_unread, error: null } : { data: null, error: { message: 'no' } });
  };
  return { db: db as unknown as SupabaseClient<Database>, calls, rpcs };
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
    const badge = await loadUnreadTotal(db, WS);
    const inbox = await loadInbox(db, WS, ME);
    // a: 1 after the read mark (the old one and my own do not count); b: 2 (never read); the past client: none.
    expect(badge).toBe(3);
    expect(inbox.reduce((n, r) => n + r.unread, 0)).toBe(badge);
  });

  it('leaves out a message its sender has deleted since, in the badge and in the inbox', async () => {
    const w = world();
    Object.assign(w.messages[4]!, { body: 'This message was deleted', deleted_at: t(10) });
    expect(await loadUnreadTotal(fakeDb(w).db, WS)).toBe(2);
    const row = (await loadInbox(fakeDb(w).db, WS, ME)).find((r) => r.clientId === 'b')!;
    expect(row).toMatchObject({ unread: 1, preview: 'This message was deleted', lastFromMe: false });
  });

  it('adds the unread group messages', async () => {
    const w = { ...world(), group_chats: [{ id: 'g1', workspace_id: WS }, { id: 'g2', workspace_id: WS }], group_unread: [{ group_id: 'g1', unread: 4 }, { group_id: 'g2', unread: 0 }] };
    expect(await loadUnreadTotal(fakeDb(w).db, WS)).toBe(7);
  });

  it('counts group messages with no current clients too (an empty group the coaches post in)', async () => {
    const w = { ...world(), group_chats: [{ id: 'g1', workspace_id: WS }], group_unread: [{ group_id: 'g1', unread: 2 }] };
    w.workspace_members = [];
    expect(await loadUnreadTotal(fakeDb(w).db, WS)).toBe(2);
  });

  it('counts the current workspace\'s groups only', async () => {
    const w = {
      ...world(),
      group_chats: [{ id: 'g1', workspace_id: WS }, { id: 'other', workspace_id: 'ws2' }],
      group_unread: [{ group_id: 'g1', unread: 1 }, { group_id: 'other', unread: 9 }],
    };
    expect(await loadUnreadTotal(fakeDb(w).db, WS)).toBe(4);
  });

  it('is 0 with no current clients', async () => {
    const w = world();
    w.workspace_members = [];
    expect(await loadUnreadTotal(fakeDb(w).db, WS)).toBe(0);
  });

  it('asks for its total only, in one round (it is on every page load)', async () => {
    const { db, calls, rpcs } = fakeDb(world());
    expect(await loadUnreadTotal(db, WS)).toBe(3);
    expect(calls.map((c) => [c.table, c.settledBefore])).toEqual([['group_chats', 0]]);
    expect(rpcs).toEqual([{ name: 'group_unread_counts', get: true }, { name: 'coach_inbox_unread', get: true }]);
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

describe('loadInbox (the database function coach_inbox)', () => {
  /** 40 clients whose last messages are older than the newest 1,000 in the workspace. */
  function quietClients() {
    const w = world();
    for (let i = 0; i < 40; i++) {
      w.workspace_members.push({ workspace_id: WS, role: 'client', user_id: `q${i}` });
      w.conversations.push({ id: `cq${i}`, workspace_id: WS, client_id: `q${i}`, last_message_at: t(0) });
      w.profiles.push({ id: `q${i}`, full_name: `Quiet ${i}` });
      w.messages.push({ conversation_id: `cq${i}`, workspace_id: WS, sender_id: `q${i}`, body: `hi ${i}`, image_paths: [], created_at: t(0) });
    }
    for (let i = 0; i < 1000; i++) {
      w.messages.push({ conversation_id: 'ca', workspace_id: WS, sender_id: 'a', body: 'x', image_paths: [], created_at: new Date(Date.UTC(2026, 10, 5, 11, 0, 0, i)).toISOString() });
    }
    return w;
  }

  it('gives one row per current client with its latest message and unread count', async () => {
    const noName = world();
    noName.profiles.pop();
    noName.workspace_members.push({ workspace_id: WS, role: 'client', user_id: 'silent' });
    // A photo-only latest message.
    noName.messages.push({ conversation_id: 'cb', workspace_id: WS, sender_id: 'b', body: '', image_paths: ['p.webp'], created_at: t(10) } as never);
    const rows = await loadInbox(fakeDb(noName).db, WS, ME);
    expect(rows.map((r) => ({ id: r.clientId, name: r.name, conv: r.conversationId, at: r.lastMessageAt, preview: r.preview, me: r.lastFromMe, unread: r.unread }))).toEqual(
      expect.arrayContaining([
        { id: 'a', name: 'Ann A', conv: 'ca', at: t(5), preview: 'mine', me: true, unread: 1 },
        { id: 'b', name: 'Client', conv: 'cb', at: t(9), preview: '📷 Photo', me: false, unread: 3 },
        { id: 'silent', name: 'Client', conv: null, at: null, preview: '', me: false, unread: 0 },
      ]),
    );
    expect(rows).toHaveLength(3);
  });

  it('shows deleted latest messages as deleted lines', async () => {
    const deleted = world();
    Object.assign(deleted.messages[4]!, { body: 'This message was deleted', deleted_at: t(10) });
    deleted.messages.push({ conversation_id: 'ca', workspace_id: WS, sender_id: ME, body: 'This message was deleted', image_paths: [], created_at: t(11), deleted_at: t(12) } as never);
    const lines = (await loadInbox(fakeDb(deleted).db, WS, ME)).map((r) => [r.clientId, r.preview, r.lastFromMe]);
    expect(lines).toEqual(expect.arrayContaining([['a', 'You deleted this message', false], ['b', 'This message was deleted', false]]));
  });

  it('is one request however many quiet clients there are, and counts every unread message', async () => {
    const { db, calls, rpcs } = fakeDb(quietClients());
    const rows = await loadInbox(db, WS, ME);
    expect(calls).toHaveLength(0);
    expect(rpcs).toEqual([{ name: 'coach_inbox', get: true }]);
    expect(rows.find((r) => r.clientId === 'a')?.unread).toBe(1001);
    expect(rows.find((r) => r.clientId === 'q7')).toMatchObject({ preview: 'hi 7', unread: 1 });
    expect(await loadUnreadTotal(fakeDb(quietClients()).db, WS)).toBe(rows.reduce((n, r) => n + r.unread, 0));
  });

  it('a failing function is an error, not a reason to read the tables', async () => {
    const { db, calls } = fakeDb(world(), 'broken');
    await expect(loadInbox(db, WS, ME)).rejects.toThrow('too slow');
    await expect(loadUnreadTotal(db, WS)).rejects.toThrow('too slow');
    expect(calls.filter((c) => c.table !== 'group_chats')).toEqual([]);
  });

  it('a database without the function is an error too: never one request per conversation', async () => {
    const { db, calls } = fakeDb(quietClients(), 'missing');
    await expect(loadInbox(db, WS, ME)).rejects.toThrow('Could not load messages');
    await expect(loadUnreadTotal(db, WS)).rejects.toThrow('Could not count unread messages');
    expect(calls.filter((c) => c.table !== 'group_chats')).toEqual([]);
  });
});
