import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadLastTimes } from './coach-session';
import { loadOverview } from './home-v2/data';
import { loadProgression } from './progression';
import { createBrowserSupabase } from './supabase/client';
import { retryingFetch } from './supabase/retry-fetch';
import { createServerSupabase } from './supabase/server';

// The server client reads the request's cookies and host; here there are none.
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ getAll: () => [], set: () => undefined }),
  headers: () => Promise.resolve(new Headers({ host: 'localhost:3000' })),
}));

// Reads that go through a database function, sent as a GET so the one retry after a gateway error covers them.
const CLIENT = '00000000-0000-4000-8000-000000000001';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** A real Supabase client whose answers are given in turn. */
function clientWith(...answers: { status: number; body: unknown }[]) {
  const f = vi.fn<typeof fetch>(() => {
    const a = answers.shift();
    return a ? Promise.resolve(new Response(JSON.stringify(a.body), { status: a.status })) : Promise.reject(new Error('no more answers'));
  });
  const supabase: SupabaseClient<Database> = createClient<Database>('https://x.supabase.co', 'key', {
    auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: retryingFetch(f, 0) },
  });
  const sent = () => f.mock.calls.map(([input, init]) => ({ method: init?.method, url: new URL(input instanceof Request ? input.url : input), cache: init?.cache }));
  return { supabase, sent };
}
const gatewayError = { status: 502, body: { message: 'An invalid response was received from the upstream server' } };

describe('reads by GET', () => {
  it('last results: a gateway error is asked again, with only ids in the address', async () => {
    const { supabase, sent } = clientWith(gatewayError, { status: 200, body: [] });
    expect(await loadLastTimes(supabase, CLIENT, [id(2), id(3)])).toEqual({});
    expect(sent().map((s) => s.method)).toEqual(['GET', 'GET']);
    expect(sent().map((s) => s.cache)).toEqual(['no-store', 'no-store']);
    expect(Object.fromEntries(sent()[0]!.url.searchParams)).toEqual({ p_client_id: CLIENT, p_exercise_ids: `{${id(2)},${id(3)}}` });
  });

  it('last results: a list too long for an address goes as a POST, once', async () => {
    const { supabase, sent } = clientWith(gatewayError);
    await expect(loadLastTimes(supabase, CLIENT, Array.from({ length: 101 }, (_, i) => id(i)))).rejects.toThrow('Could not load last results');
    expect(sent().map((s) => s.method)).toEqual(['POST']);
  });

  it('progression: a gateway error is asked again, with only ids in the address; a long list goes as a POST, once', async () => {
    const { supabase, sent } = clientWith(gatewayError, { status: 200, body: [] });
    expect(await loadProgression(supabase, id(1), [id(2), id(3)], [])).toEqual({});
    expect(sent().map((s) => s.method)).toEqual(['GET', 'GET']);
    expect(Object.fromEntries(sent()[0]!.url.searchParams)).toEqual({ p_workout_id: id(1), p_exercise_ids: `{${id(2)},${id(3)}}` });
    const long = clientWith(gatewayError);
    await expect(loadProgression(long.supabase, id(1), Array.from({ length: 101 }, (_, i) => id(i)), [])).rejects.toThrow('Could not load progression');
    expect(long.sent().map((s) => s.method)).toEqual(['POST']);
  });

  it('home overview: a gateway error is asked again, with an id, two dates and the time zone in the address', async () => {
    const row = { active_clients: 1, paused_clients: 0, due_workouts: 2, done_workouts: 1, forms_sent: 0, forms_returned: 0, new_prs: 0 };
    const { supabase, sent } = clientWith(gatewayError, { status: 200, body: [row] });
    expect(await loadOverview(supabase, id(9), { from: '2026-12-20', to: '2026-12-26' }, 'America/New_York')).toMatchObject({ activeClients: 1, dueWorkouts: 2 });
    expect(sent().map((s) => s.method)).toEqual(['GET', 'GET']);
    expect(Object.fromEntries(sent()[1]!.url.searchParams)).toEqual({ p_workspace: id(9), p_from: '2026-12-20', p_to: '2026-12-26', p_tz: 'America/New_York' });
  });
});

describe('how often the browser sends one read that keeps failing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'key');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'key');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const dropped = () => Promise.reject(new TypeError('Failed to fetch'));
  const status = (s: number) => () => Promise.resolve(new Response('{"message":"no"}', { status: s }));

  // 503 and a dropped connection are the library's own to repeat (three more times); 502 and 504 it leaves to us (once).
  it.each([
    ['a 502', status(502), 2],
    ['a 504', status(504), 2],
    ['a 503', status(503), 4],
    ['a dropped connection', dropped, 4],
  ])('%s', async (_name, answer, sends) => {
    const f = vi.fn<typeof fetch>(answer);
    vi.stubGlobal('fetch', f);
    const read = createBrowserSupabase().from('workouts').select('id');
    const done = Promise.resolve(read);
    await vi.runAllTimersAsync();
    expect((await done).error).not.toBeNull();
    expect(f).toHaveBeenCalledTimes(sends);
  });
});

// The real clients with the real library (postgrest-js repeats a GET after a 503 or a dropped connection, up to three
// more times, each marked X-Retry-Count). Counted: how often one request really goes out.
describe('how often one failing request is sent, counted with the real library', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://x.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'key');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'key');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  type Answer = number | 'dropped';
  /** Answers in turn; the last one goes on for good. */
  const answering = (...answers: Answer[]) => {
    let i = 0;
    return vi.fn<typeof fetch>(() => {
      const a = answers[Math.min(i++, answers.length - 1)]!;
      return a === 'dropped' ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(new Response(JSON.stringify({ message: `gateway ${a}` }), { status: a }));
    });
  };
  const clientOf = async (where: 'browser' | 'server', f: typeof fetch) => {
    vi.stubGlobal('fetch', f);
    return where === 'browser' ? createBrowserSupabase() : createServerSupabase();
  };
  const settle = async <T,>(p: PromiseLike<T>): Promise<T> => {
    const done = Promise.resolve(p);
    for (let i = 0; i < 60; i++) await vi.advanceTimersByTimeAsync(1000);
    return done;
  };

  it.each([
    // After a 502 or 504: one repeat at most, whatever the repeat gets back.
    ['browser', 'a 502 for good', [502], 2, 502],
    ['browser', 'a 504 for good', [504], 2, 504],
    ['browser', 'a 502, then a 503 for good', [502, 503], 2, 502],
    ['browser', 'a 502, then no answer for good', [502, 'dropped'], 2, 502],
    ['browser', 'a 502 and a 503 in turn', [502, 503, 502, 503, 502, 503, 502, 503, 502, 503], 2, 502],
    // A 503 or a dropped connection first is the library's own; its repeats are never repeated by us.
    ['browser', 'a 503, then a 502 for good', [503, 502], 2, 502],
    ['browser', 'a 503 for good', [503], 4, 503],
    ['browser', 'no answer for good', ['dropped'], 4, 0],
    ['browser', 'no answer and a 502 in turn', ['dropped', 502, 'dropped', 502, 'dropped', 502, 'dropped', 502], 2, 502],
    ['server', 'a 502 for good', [502], 2, 502],
    ['server', 'a 504 for good', [504], 2, 504],
    ['server', 'a 502, then a 503 for good', [502, 503], 2, 502],
    ['server', 'a 502, then no answer for good', [502, 'dropped'], 2, 502],
    ['server', 'a 503, then a 502 for good', [503, 502], 2, 502],
    // The server's own repeat, then the library's three: never our repeat on top of the library's.
    ['server', 'a 503 for good', [503], 5, 503],
    ['server', 'no answer for good', ['dropped'], 5, 0],
    ['server', 'a 503 and a 502 in turn', [503, 502, 503, 502, 503, 502, 503, 502], 2, 502],
  ] as const)('%s, %s', async (where, _name, answers, sends, status) => {
    const f = answering(...answers);
    const supabase = await clientOf(where, f);
    const got = await settle(supabase.from('workouts').select('id'));
    expect(got.error).not.toBeNull();
    expect(got.status).toBe(status);
    expect(f).toHaveBeenCalledTimes(sends);
  });

  it.each(['browser', 'server'] as const)('%s: the answer handed back after a failed repeat is the first one, whole', async (where) => {
    const f = answering(502, 503);
    const got = await settle((await clientOf(where, f)).from('workouts').select('id'));
    expect(got.status).toBe(502);
    expect(got.error?.message).toContain('gateway 502');
  });

  it.each(['browser', 'server'] as const)('%s: a read that works on the repeat gives its rows', async (where) => {
    let n = 0;
    const f = vi.fn<typeof fetch>(() => Promise.resolve(n++ === 0 ? new Response('{"message":"no"}', { status: 502 }) : new Response('[{"id":"a"}]', { status: 200 })));
    const got = await settle((await clientOf(where, f)).from('workouts').select('id'));
    expect(got.error).toBeNull();
    expect(got.data).toEqual([{ id: 'a' }]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['browser', 502], ['browser', 503], ['browser', 504], ['browser', 'dropped'],
    ['server', 502], ['server', 503], ['server', 504], ['server', 'dropped'],
  ] as const)('%s: a write that gets %s is sent once', async (where, answer) => {
    const f = answering(answer);
    const supabase = await clientOf(where, f);
    const got = await settle(supabase.from('workouts').insert({ name: 'x' } as never));
    expect(got.error).not.toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0]![1]?.method).toBe('POST');
  });
});
