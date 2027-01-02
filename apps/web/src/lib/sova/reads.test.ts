import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { addDays, ASSISTANT_LIMITS } from '@caltracker/shared';
import { MISSED_CASES } from '../../../../../packages/shared/test/assistant/missed-cases';
import { supabaseReads } from './reads';
import { MESSAGES_READ, runReadTool } from './tools';
import { supabaseWorkoutReads } from './workout-reads';

// The database leaves out clients who switched the assistant off (supabase/tests/assistant_client_switch.test.sql).
// Here: every read goes through those functions, for the Sova workspace, and nothing is kept between reads.

const WS = '0a000000-0000-4000-8000-000000000001';
const SAM = '1c000000-0000-4000-8000-000000000003';
const KIM = '1d000000-0000-4000-8000-000000000004';
const MAYA = '1e000000-0000-4000-8000-000000000005';
const TODAY = '2027-01-05';

const DATA: Record<string, unknown[]> = {
  assistant_read_clients: [
    { client_id: SAM, first_name: 'Sam', last_name: 'Lee', joined_at: '2026-09-01T00:00:00Z' },
    { client_id: KIM, first_name: 'Kim', last_name: null, joined_at: '2026-09-01T00:00:00Z' },
  ],
  assistant_clients_off: [{ client_id: MAYA, first_name: 'Maya', last_name: 'Torres' }],
  assistant_read_finished: [
    { client_id: SAM, finished_at: '2026-12-20T10:00:00Z' },
    { client_id: SAM, finished_at: '2026-12-30T10:00:00Z' },
    { client_id: KIM, finished_at: '2027-01-04T10:00:00Z' },
  ],
  assistant_read_inbox: [{ client_id: KIM, last_message_at: '2027-01-04T09:00:00Z', last_from_client: true, unread: 2 }],
  assistant_read_week: [
    { scheduled_on: '2027-01-02', name: 'Legs', done: true, left_undone: false },
    { scheduled_on: '2027-01-03', name: 'Push', done: false, left_undone: true },
    { scheduled_on: TODAY, name: 'Pull', done: false, left_undone: true },
  ],
  assistant_read_messages: [
    { from_client: true, sent_at: '2027-01-04T09:00:00Z', body: 'Hi' },
    { from_client: false, sent_at: '2027-01-04T09:01:00Z', body: '  ' },
  ],
};
function setup(fail: string[] = []) {
  const rpc = vi.fn((fn: string, args: Record<string, unknown>, opts: unknown) => {
    expect(args.p_workspace).toBe(WS);
    expect(opts).toEqual({ get: true });
    return Promise.resolve(fail.includes(fn) ? { data: null, error: { code: '42501' } } : { data: DATA[fn], error: null });
  });
  return { rpc, reads: supabaseReads({ rpc } as never, WS, TODAY) };
}

describe('Sova reads', () => {
  it('client list and off list, sorted, asked afresh each time', async () => {
    const { reads, rpc } = setup();
    expect(await reads.clients()).toEqual([{ id: KIM, name: 'Kim' }, { id: SAM, name: 'Sam Lee' }]);
    await reads.clients();
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(await reads.off()).toEqual([{ id: MAYA, name: 'Maya Torres' }]);
  });
  it('who needs me: days since the newest workout, then unread messages', async () => {
    expect(await setup().reads.needs()).toEqual([
      { clientId: SAM, reason: 'No workout for 6 days' },
      { clientId: KIM, reason: 'Sent a message yesterday' },
    ]);
    expect(await setup(['assistant_read_inbox']).reads.needs()).toHaveLength(1);
  });
  it('a week and messages', async () => {
    const { reads, rpc } = setup();
    expect(await reads.week(SAM)).toMatchObject({ planned: 3, done: 1, missed: 1 });
    expect(rpc.mock.calls[0]![1]).toMatchObject({ p_client: SAM, p_from: '2026-12-30', p_to: TODAY });
    expect(await reads.messages(SAM)).toEqual([{ from: 'client', at: '2027-01-04T09:00:00Z', text: 'Hi' }]);
  });
  it('a refusal from the database is a failed read, never an empty one', async () => {
    const all = setup(Object.keys(DATA)).reads;
    for (const p of [all.clients(), all.off(), all.needs(), all.waiting(), all.week(MAYA), all.messages(MAYA)]) await expect(p).rejects.toThrow();
  });
  it('a full page of messages reads as "this many or more"; one fewer is an exact count', async () => {
    const tile = async (count: number) => {
      const { rpc } = setup();
      const db = { rpc: (fn: string, args: Record<string, unknown>, opts: unknown) => (fn === 'assistant_read_messages' ? Promise.resolve({ data: Array.from({ length: Math.min(count, args.p_limit as number) }, () => ({ from_client: true, sent_at: `${TODAY}T09:00:00Z`, body: 'Hi' })), error: null }) : rpc(fn, args, opts)) };
      const { view } = await runReadTool('get_client_week', { client_id: SAM }, supabaseReads(db as never, WS, TODAY), {});
      return view?.kind === 'week' ? view.tiles.find((x) => x.label === 'Messages')?.value : undefined;
    };
    expect(await tile(MESSAGES_READ + 5)).toBe(`${MESSAGES_READ}+`);
    expect(await tile(MESSAGES_READ - 1)).toBe(String(MESSAGES_READ - 1));
  });
  it('no table is read directly', () => {
    expect(readFileSync(join(__dirname, 'reads.ts'), 'utf8')).not.toMatch(/\.from\(/);
  });

  it('a week carries the tile numbers: days since the last workout and this week’s messages', async () => {
    const week = await setup().reads.week(SAM);
    expect([week.planned, week.done, week.missed, week.lastTrained, week.messages]).toEqual([3, 1, 1, 6, 2]);
  });
  it('a week still answers when the tile numbers can’t be read', async () => {
    const week = await setup(['assistant_read_finished', 'assistant_read_messages']).reads.week(SAM);
    expect(week.planned).toBe(3);
    expect(week).not.toHaveProperty('lastTrained');
    expect(week).not.toHaveProperty('messages');
  });
});

describe('a week uses the same words as Home', () => {
  it.each(MISSED_CASES)('$name: $word', async (c) => {
    const rows: Record<string, unknown[]> = {
      assistant_read_clients: [{ client_id: SAM, first_name: 'Sam', last_name: 'Lee', joined_at: `${addDays(TODAY, c.joined ?? -60)}T10:00:00Z` }],
      assistant_read_week: [{ scheduled_on: addDays(TODAY, c.day), name: 'Legs', ...c.row }],
    };
    const rpc = (fn: string) => Promise.resolve({ data: rows[fn] ?? [], error: null });
    const reads = supabaseReads({ rpc } as never, WS, TODAY, 'UTC');
    expect(await reads.week(SAM)).toMatchObject({
      planned: 1,
      done: c.word === 'done' ? 1 : 0,
      missed: c.word === 'missed' ? 1 : 0,
      workouts: [{ on: addDays(TODAY, c.day), name: 'Legs', status: c.word }],
    });
    // The model gets the word only: not that a swap was chosen or done.
    expect((await runReadTool('get_client_week', { client_id: SAM }, reads, {})).content).not.toMatch(/swap|undone/i);
  });
});

describe('who needs me', () => {
  const id = (n: number) => `2a000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const client = (n: number, joined_at = '2026-09-01T00:00:00Z') => ({ client_id: id(n), first_name: `Client ${n}`, last_name: null, joined_at });
  const open = [{ scheduled_on: '2027-01-02', name: 'Legs', done: false, left_undone: true }];
  type Over = { clients: unknown[]; finished?: unknown[]; inbox?: unknown[]; week?: (client: string) => { data?: unknown[]; code?: string }; zone?: string };
  const needs = ({ clients, finished = [], inbox = [], week = () => ({ data: open }), zone = 'UTC' }: Over) => {
    const weeks: Record<string, unknown>[] = [];
    const rpc = (fn: string, args: Record<string, unknown>) => {
      if (fn === 'assistant_read_week') {
        weeks.push(args);
        const w = week(args.p_client as string);
        return Promise.resolve(w.code ? { data: null, error: { code: w.code } } : { data: w.data, error: null });
      }
      return Promise.resolve({ data: { assistant_read_clients: clients, assistant_read_finished: finished, assistant_read_inbox: inbox }[fn], error: null });
    };
    const reads = supabaseReads({ rpc } as never, WS, TODAY, zone);
    return { weeks, reads, out: reads.needs() };
  };
  const unread = (n: number, more = {}) => ({ client_id: id(n), last_message_at: '2027-01-04T09:00:00Z', last_from_client: true, unread: 2, ...more });

  it('everyone is listed, not only the first five', async () => {
    const all = Array.from({ length: 12 }, (_, i) => client(i));
    expect(await needs({ clients: all, inbox: [unread(11)] }).out).toHaveLength(12);
  });
  it('an unread message is kept for a client who also has no recent workout', async () => {
    const { out } = needs({ clients: [client(1)], finished: [{ client_id: id(1), finished_at: '2026-12-30T10:00:00Z' }], inbox: [unread(1)] });
    expect(await out).toEqual([{ clientId: id(1), reason: 'No workout for 6 days · Sent a message yesterday' }]);
  });
  it('an unread message counts when something was sent to the client after it', async () => {
    const { out } = needs({ clients: [client(1), client(2)], finished: [1, 2].map((n) => ({ client_id: id(n), finished_at: `${TODAY}T08:00:00Z` })), inbox: [unread(1, { last_from_client: false }), unread(2, { last_from_client: false, unread: 1 })] });
    expect((await out).map((n) => n.reason)).toEqual(['2 unread messages', '1 unread message']);
  });
  describe('"is anyone waiting for a reply?"', () => {
    const opened = (n: number, more = {}) => unread(n, { unread: 0, ...more });
    it('the client wrote last, opened or not, in the last 14 days; who stopped training is not an answer', async () => {
      const { reads } = needs({
        clients: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => client(n)),
        inbox: [
          unread(1),
          opened(2, { last_message_at: '2026-12-23T09:00:00Z' }), // 13 days ago
          opened(3, { last_message_at: '2026-12-22T09:00:00Z' }), // 14 days ago
          opened(4, { last_from_client: false }), // the coach wrote last
          unread(5, { last_from_client: false }), // not opened, then an automatic message
          opened(6, { last_message_at: null, last_from_client: false }), // every message deleted
          unread(7, { last_message_at: '2026-12-01T09:00:00Z' }), // still not opened
          opened(99), // switched the assistant off since: not on the client list
        ],
      });
      const r = await runReadTool('who_needs_me_today', {}, reads, { waiting: true });
      expect(r.view?.kind === 'clients' && r.view.rows.map((x) => [x.clientId, x.line])).toEqual([
        [id(7), 'Sent a message 35 days ago'],
        [id(2), 'Sent a message 13 days ago'],
        [id(1), 'Sent a message yesterday'],
        [id(5), '2 unread messages'],
      ]);
      expect(r.content).not.toContain('No workout');
      expect(r.content).toContain('wrote last');
      expect(JSON.parse(r.content)).toMatchObject({ total: 4 });
      // "Who needs me" stays unread only.
      expect((await reads.needs()).find((n) => n.clientId === id(2))?.reason).toBe('No workout for 30+ days');
    });
    it('messages that can’t be read are an error, never "nobody"', async () => {
      const r = await runReadTool('who_needs_me_today', {}, setup(['assistant_read_inbox']).reads, { waiting: true });
      expect([r.isError, r.content]).toEqual([true, '{"error":"read_failed"}']);
    });
  });
  it('a new client who has not trained is not called 30+ days', async () => {
    const { out } = needs({ clients: [client(1, '2026-12-30T10:00:00Z'), client(2), client(3, '2027-01-02T10:00:00Z')] });
    expect(await out).toEqual([
      { clientId: id(2), reason: 'No workout for 30+ days' },
      { clientId: id(1), reason: 'No workout yet' },
    ]);
  });
  it('a client with nothing left to do on their schedule is not flagged for it', async () => {
    const { out, weeks } = needs({ clients: [client(1), client(2), client(3)], week: (c) => ({ data: c === id(1) ? [] : c === id(2) ? [{ ...open[0], done: true, left_undone: false }] : open }) });
    expect((await out).map((n) => n.clientId)).toEqual([id(3)]);
    // No more than the client was told: the last 7 days.
    expect(weeks[0]).toMatchObject({ p_from: '2026-12-30', p_to: TODAY });
  });
  it('a workout planned for today is not skipped yet', async () => {
    const { out } = needs({ clients: [client(1)], week: () => ({ data: [{ scheduled_on: TODAY, name: 'Pull', done: false, left_undone: true }] }) });
    expect(await out).toEqual([]);
  });
  it('a chosen swap, a finished swap or a workout from before they joined is nothing skipped', async () => {
    const day = (scheduled_on: string, done: boolean, left_undone: boolean) => ({ data: [{ scheduled_on, name: 'Legs', done, left_undone }] });
    const { out } = needs({
      clients: [client(1), client(2), client(3, '2026-12-31T10:00:00Z'), client(4, '2026-12-31T10:00:00Z')],
      week: (c) => (c === id(1) ? day('2027-01-02', false, false) : c === id(2) ? day('2027-01-02', true, false) : day(c === id(3) ? '2026-12-30' : '2026-12-31', false, true)),
    });
    expect(await out).toEqual([{ clientId: id(4), reason: 'No workout yet' }]);
  });
  it('schedules are read only for clients who have not trained lately', async () => {
    const { out, weeks } = needs({ clients: [client(1), client(2)], finished: [{ client_id: id(1), finished_at: '2027-01-04T10:00:00Z' }] });
    await out;
    expect(weeks.map((w) => w.p_client)).toEqual([id(2)]);
  });
  it('a client who switches off during the read is left out; any other failure fails the read', async () => {
    expect(await needs({ clients: [client(1), client(2)], inbox: [unread(1)], week: (c) => (c === id(1) ? { code: '42501' } : { data: open }) }).out).toEqual([{ clientId: id(2), reason: 'No workout for 30+ days' }]);
    await expect(needs({ clients: [client(1)], week: () => ({ code: '57014' }) }).out).rejects.toThrow();
  });
  it('days are the coach’s own, not UTC', async () => {
    // 01:30 on 1 Jan in India is still 31 Dec in UTC: 4 days ago there, 5 in UTC.
    const over = { clients: [client(1)], finished: [{ client_id: id(1), finished_at: '2026-12-31T20:00:00Z' }], inbox: [unread(1, { last_message_at: '2027-01-04T20:00:00Z' })] };
    expect(await needs({ ...over, zone: 'Asia/Kolkata' }).out).toEqual([{ clientId: id(1), reason: 'Sent a message today' }]);
    expect(await needs(over).out).toEqual([{ clientId: id(1), reason: 'No workout for 5 days · Sent a message yesterday' }]);
  });
  it('the week and "last trained" use the coach’s days too', async () => {
    const at = '2027-01-03T20:00:00Z';
    const rpc = (fn: string) => Promise.resolve({ data: fn === 'assistant_read_clients' ? DATA[fn] : fn === 'assistant_read_finished' ? [{ client_id: SAM, finished_at: at }] : fn === 'assistant_read_messages' ? [{ from_client: true, sent_at: '2026-12-29T20:00:00Z', body: 'Hi' }] : [], error: null });
    const india = await supabaseReads({ rpc } as never, WS, TODAY, 'Asia/Kolkata').week(SAM);
    expect([india.lastTrained, india.messages]).toEqual([1, 1]);
    const utc = await supabaseReads({ rpc } as never, WS, TODAY, 'UTC').week(SAM);
    expect([utc.lastTrained, utc.messages]).toEqual([2, 0]);
    expect((await supabaseWorkoutReads({ rpc } as never, WS, TODAY, 'Asia/Kolkata').lastTrained()).get(SAM)).toBe(1);
  });
  it('a long list fits the proxy: the coach sees everyone, the model the total and the first ones', async () => {
    const people = Array.from({ length: 150 }, (_, i) => ({ id: id(i), name: `Client Number ${i}` }));
    const reads = { clients: () => Promise.resolve(people), needs: () => Promise.resolve(people.map((c) => ({ clientId: c.id, reason: 'No workout for 30+ days · Sent a message 12 days ago' }))) };
    const r = await runReadTool('who_needs_me_today', {}, reads as never, {});
    expect(r.view?.kind === 'clients' && r.view.rows.length).toBe(150);
    expect(r.content.length).toBeLessThan(ASSISTANT_LIMITS.maxToolResultChars);
    const data = JSON.parse(r.content) as { total: number; clients: unknown[]; more_not_listed: number };
    expect([data.total, data.clients.length + data.more_not_listed]).toEqual([150, 150]);
  });
});
