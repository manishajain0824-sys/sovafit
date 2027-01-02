import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import type { Database } from '@caltracker/shared';
import { deleteChats, listChats, openChat, saveChat, takeNotices } from './history';

const WS = 'ws';
/** A query that remembers its calls and ends with `answer`. */
function db(answer: unknown) {
  const calls: unknown[][] = [];
  const q: object = new Proxy({}, {
    get: (_t, name: string) => (name === 'then' ? (done: (v: unknown) => void) => done(answer) : (...a: unknown[]) => (calls.push([name, ...a]), q)),
  });
  return { calls, client: { from: (t: string) => (calls.push(['from', t]), q), rpc: (...a: unknown[]) => (calls.push(['rpc', ...a]), Promise.resolve(answer)) } as unknown as SupabaseClient<Database> };
}
const broken = { from: () => { throw new Error('offline'); }, rpc: vi.fn().mockRejectedValue(new Error('offline')) } as unknown as SupabaseClient<Database>;
const chat = { title: 't', note: '', tainted: false, clients: [], messages: [] };

describe('saved chats in the database', () => {
  it('tells a deleted, a removed client’s and a full chat from a failed save', async () => {
    const saved = (message: string | null) => saveChat(db({ error: message ? { message } : null }).client, WS, 'id', true, chat);
    expect(await Promise.all([null, 'chat_gone', 'client_gone', 'chat_full', 'no_access', 'bad_chat'].map(saved))).toEqual(['saved', 'gone', 'client_gone', 'full', 'failed', 'failed']);
    expect(await saveChat(broken, WS, 'id', true, chat)).toBe('failed');
  });
  it('lists and opens in order, in this workspace only', async () => {
    const list = db({ data: [{ id: 'a', title: 't', note: 'n', last_at: 'x' }], error: null });
    expect(await listChats(list.client, WS)).toEqual([{ id: 'a', title: 't', note: 'n', lastAt: 'x' }]);
    expect(list.calls).toContainEqual(['eq', 'workspace_id', WS]);
    const row = { id: 'a', last_at: 'x', tainted: true, assistant_thread_clients: [{ client_id: 'c' }], assistant_messages: [{ id: '2', role: 'sova', text: 'two', card: null, seq: 2 }, { id: '1', role: 'coach', text: 'one', card: null, seq: 1 }, { id: '3', role: 'odd', text: '', card: null, seq: 3 }] };
    expect(await openChat(db({ data: row, error: null }).client, WS, 'a')).toEqual({ id: 'a', lastAt: 'x', tainted: true, clients: ['c'], messages: [{ id: '1', role: 'coach', text: 'one' }, { id: '2', role: 'sova', text: 'two' }] });
    expect(await openChat(db({ data: null, error: null }).client, WS, 'a')).toBe('gone');
    expect(await openChat(db({ data: null, error: {} }).client, WS, 'a')).toBe('failed');
    expect([await listChats(broken, WS), await openChat(broken, WS, 'a')]).toEqual([null, 'failed']);
  });
  it('deletes one, or all in this workspace, and says when it could not', async () => {
    const one = db({ error: null });
    expect(await deleteChats(one.client, WS, 'a')).toBe(true);
    expect(one.calls.filter((c) => c[0] === 'eq')).toEqual([['eq', 'workspace_id', WS], ['eq', 'id', 'a']]);
    const all = db({ error: null });
    await deleteChats(all.client, WS, null);
    expect(all.calls.filter((c) => c[0] === 'eq')).toEqual([['eq', 'workspace_id', WS]]);
    expect([await deleteChats(db({ error: {} }).client, WS, 'a'), await deleteChats(broken, WS, null)]).toEqual([false, false]);
  });
  it('a notice that can’t be read is no notice', async () => {
    expect(await takeNotices(db({ data: { dropped: 1, client_removed: 2 } }).client, WS)).toEqual({ dropped: 1, clientRemoved: 2 });
    expect(await takeNotices(broken, WS)).toEqual({ dropped: 0, clientRemoved: 0 });
  });
});
