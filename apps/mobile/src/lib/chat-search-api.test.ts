import { beforeEach, describe, expect, it, vi } from 'vitest';

type Call = [string, ...unknown[]];
const h = vi.hoisted(() => ({ calls: [] as Call[][], answers: [] as { data: unknown; error: null | { message: string } }[], current: [] as Call[] }));
vi.mock('./supabase', () => {
  const builder = () => {
    const calls: Call[] = [];
    h.calls.push(calls);
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'is', 'ilike', 'not', 'order', 'range', 'limit', 'lte', 'gt']) q[m] = (...a: unknown[]) => (calls.push([m, ...a]), q);
    q.maybeSingle = () => (calls.push(['maybeSingle']), q);
    q.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(h.answers.shift() ?? { data: [], error: null }).then(ok, bad);
    return q;
  };
  return { supabase: { from: (table: string) => { const q = builder(); h.calls[h.calls.length - 1]?.push(['from', table]); return q; } } };
});

import { MEDIA_PAGE, SEARCH_PAGE, chatMediaCount, loadAround, loadChatMedia, loadNewer, searchChat } from './chat-search-api';

const has = (calls: Call[], ...want: unknown[]) => calls.some((c) => JSON.stringify(c) === JSON.stringify(want));
const GROUP = { kind: 'group', id: 'g1' } as const;
const COACH = { kind: 'coach', id: 'c1' } as const;

beforeEach(() => {
  h.calls = [];
  h.answers = [];
});

describe('search in one chat', () => {
  it('asks only this group, never a deleted message, newest first, a page at a time', async () => {
    h.answers.push({ data: [{ id: 'm1', sender_id: 'u1', body: 'rack', image_paths: [], created_at: 'x', deleted_at: null }], error: null });
    const page = await searchChat(GROUP, 'rack', 0);
    const q = h.calls[0] ?? [];
    expect(has(q, 'from', 'group_messages')).toBe(true);
    expect(has(q, 'eq', 'group_id', 'g1')).toBe(true);
    expect(has(q, 'is', 'deleted_at', null)).toBe(true);
    expect(has(q, 'ilike', 'body', '%rack%')).toBe(true);
    expect(has(q, 'order', 'created_at', { ascending: false })).toBe(true);
    expect(has(q, 'range', 0, SEARCH_PAGE)).toBe(true);
    expect(page.rows.map((r) => r.id)).toEqual(['m1']);
    expect(page.more).toBe(false);
  });

  it('asks the coach chat by its conversation, and drops a deleted row that slipped through', async () => {
    h.answers.push({ data: [{ id: 'a', sender_id: 'u', body: 'rack', image_paths: [], created_at: 'x', deleted_at: '2026-01-01' }], error: null });
    const page = await searchChat(COACH, 'rack', 30);
    const q = h.calls[0] ?? [];
    expect(has(q, 'from', 'messages')).toBe(true);
    expect(has(q, 'eq', 'conversation_id', 'c1')).toBe(true);
    expect(has(q, 'range', 30, 30 + SEARCH_PAGE)).toBe(true);
    expect(page.rows).toEqual([]);
  });

  it('reads one extra row to know there is more, and shows only a page', async () => {
    h.answers.push({ data: Array.from({ length: SEARCH_PAGE + 1 }, (_, i) => ({ id: `m${i}`, sender_id: 'u', body: 'rack', image_paths: [], created_at: 'x', deleted_at: null })), error: null });
    const page = await searchChat(GROUP, 'rack', 0);
    expect(page.rows).toHaveLength(SEARCH_PAGE);
    expect(page.more).toBe(true);
  });

  it('throws when the read fails', async () => {
    h.answers.push({ data: null, error: { message: 'offline' } });
    await expect(searchChat(GROUP, 'rack', 0)).rejects.toThrow();
  });
});

describe('media of one chat', () => {
  it('group: photos only, not deleted, not expired', async () => {
    await loadChatMedia(GROUP, null);
    const q = h.calls[0] ?? [];
    expect(has(q, 'is', 'deleted_at', null)).toBe(true);
    expect(has(q, 'is', 'images_expired_at', null)).toBe(true);
    expect(has(q, 'not', 'image_paths', 'eq', '{}')).toBe(true);
    expect(has(q, 'limit', MEDIA_PAGE + 1)).toBe(true);
  });

  it('coach chat: no expiry column; an earlier page goes before the oldest held', async () => {
    await loadChatMedia(COACH, '2026-12-01T00:00:00Z');
    const q = h.calls[0] ?? [];
    expect(q.some((c) => c[0] === 'is' && c[1] === 'images_expired_at')).toBe(false);
    expect(has(q, 'lte', 'created_at', '2026-12-01T00:00:00Z')).toBe(true);
  });

  it('counts photos, not messages', async () => {
    h.answers.push({ data: [{ image_paths: ['a', 'b'], deleted_at: null }, { image_paths: ['c'], deleted_at: null }, { image_paths: ['d'], deleted_at: 'x' }], error: null });
    expect(await chatMediaCount(GROUP)).toEqual({ count: 3, more: false });
  });
});

describe('a chat opened at one message', () => {
  it('reads the message, the page before it (it included) and the page after it', async () => {
    h.answers.push({ data: { id: 't', created_at: '2026-12-12T10:00:00Z', deleted_at: null }, error: null });
    h.answers.push({ data: [{ id: 't' }, { id: 'o' }], error: null });
    h.answers.push({ data: [{ id: 'n' }], error: null });
    const around = await loadAround(GROUP, 't', 'id, body');
    expect(around).toEqual({ rows: [{ id: 'n' }, { id: 't' }, { id: 'o' }], olderMore: false, newerMore: false });
    expect(has(h.calls[1] ?? [], 'lte', 'created_at', '2026-12-12T10:00:00Z')).toBe(true);
    expect(has(h.calls[2] ?? [], 'gt', 'created_at', '2026-12-12T10:00:00Z')).toBe(true);
    expect(has(h.calls[2] ?? [], 'order', 'created_at', { ascending: true })).toBe(true);
  });

  it('answers null for a message deleted or out of reach since the search', async () => {
    h.answers.push({ data: { id: 't', created_at: 'x', deleted_at: '2026-12-13' }, error: null });
    expect(await loadAround(COACH, 't', 'id')).toBeNull();
    h.answers.push({ data: null, error: null });
    expect(await loadAround(COACH, 't', 'id')).toBeNull();
  });

  it('reads newer messages after the newest held, oldest first', async () => {
    h.answers.push({ data: [{ id: 'a' }, { id: 'b' }], error: null });
    const newer = await loadNewer(COACH, '2026-12-12T10:00:00Z', 'id');
    expect(newer).toEqual({ rows: [{ id: 'a' }, { id: 'b' }], more: false });
    expect(has(h.calls[0] ?? [], 'gt', 'created_at', '2026-12-12T10:00:00Z')).toBe(true);
  });
});
