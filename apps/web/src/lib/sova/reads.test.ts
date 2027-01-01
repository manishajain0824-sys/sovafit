import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { supabaseReads } from './reads';
import { MESSAGES_READ, runReadTool } from './tools';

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
    { scheduled_on: '2027-01-02', name: 'Legs', done: true },
    { scheduled_on: '2027-01-03', name: 'Push', done: false },
    { scheduled_on: TODAY, name: 'Pull', done: false },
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
    for (const p of [all.clients(), all.off(), all.needs(), all.week(MAYA), all.messages(MAYA)]) await expect(p).rejects.toThrow();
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
