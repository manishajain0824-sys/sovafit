import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { describe, expect, it, vi } from 'vitest';
import { loadLastTimes } from './coach-session';
import { loadOverview } from './home-v2/data';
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

  it('home overview: a gateway error is asked again, with an id, two dates and the time zone in the address', async () => {
    const row = { active_clients: 1, paused_clients: 0, due_workouts: 2, done_workouts: 1, forms_sent: 0, forms_returned: 0, new_prs: 0 };
    const { supabase, sent } = clientWith(gatewayError, { status: 200, body: [row] });
    expect(await loadOverview(supabase, id(9), { from: '2026-12-20', to: '2026-12-26' }, 'America/New_York')).toMatchObject({ activeClients: 1, dueWorkouts: 2 });
    expect(sent().map((s) => s.method)).toEqual(['GET', 'GET']);
    expect(Object.fromEntries(sent()[1]!.url.searchParams)).toEqual({ p_workspace: id(9), p_from: '2026-12-20', p_to: '2026-12-26', p_tz: 'America/New_York' });
  });
});
