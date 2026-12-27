import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadLastTimes } from './coach-session';
import { loadOverview } from './home-v2/data';
import { loadProgression } from './progression';
import { createBrowserSupabase } from './supabase/client';
import { retryingFetch } from './supabase/retry-fetch';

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
