import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { forgetsSavedClaim } from './claim-state';
import { isNetworkFailure } from './network-failure';
import { holdSignedOutCalls } from './signed-out-guard';

const URL_BASE = 'https://example.supabase.co';
const KEY = 'sb_publishable_test';

const urlOf = (input: Parameters<typeof fetch>[0]): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

/** A real supabase-js client with no sign-in: what the app has once its session is gone. */
function signedOutClient() {
  const sent: string[] = [];
  const network: typeof fetch = (input) => {
    sent.push(urlOf(input).slice(URL_BASE.length));
    return Promise.resolve(new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }));
  };
  const client = createClient(URL_BASE, KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: holdSignedOutCalls(KEY, network) },
  });
  return { client, sent };
}

describe('database calls with no session', () => {
  // Not a made-up 401: offline with an expired sign-in the app also has no session, and a refusal there would drop the
  // saved coach link and count against waiting saves. "No signal" keeps both.
  it('are not sent, and fail like no signal so nothing is refused or forgotten', async () => {
    const { client, sent } = signedOutClient();
    const read = await client.from('workouts').select('id').retry(false);
    const save = await client.from('meals').insert({ id: 'x' });
    const call = await client.rpc('save_workout_log', { p: 1 });
    expect(sent).toEqual([]);
    for (const res of [read, save, call]) {
      expect(res.status).toBe(0);
      expect(isNetworkFailure(res.error)).toBe(true);
      expect(forgetsSavedClaim('read', res.error)).toBe(false);
    }
  });

  it('still send what is open to signed-out people: the update check and the invite preview', async () => {
    const { client, sent } = signedOutClient();
    await client.from('app_config').select('ios_min_build').maybeSingle();
    await client.rpc('get_invite_preview', { token: 't' });
    expect(sent.map((u) => u.split('?')[0])).toEqual(['/rest/v1/app_config', '/rest/v1/rpc/get_invite_preview']);
  });

  it('leaves sign-in and edge functions alone (accept-invite runs signed out)', async () => {
    const { client, sent } = signedOutClient();
    await client.functions.invoke('accept-invite', { body: {} });
    await client.auth.signInWithPassword({ email: 'a@example.com', password: 'p' });
    expect(sent.map((u) => u.split('?')[0])).toEqual(['/functions/v1/accept-invite', '/auth/v1/token']);
  });

  it('sends every call that carries a sign-in', async () => {
    const sent: string[] = [];
    const send = holdSignedOutCalls(KEY, (input) => {
      sent.push(urlOf(input));
      return Promise.resolve(new Response('[]'));
    });
    await send(`${URL_BASE}/rest/v1/workouts`, { headers: new Headers({ apikey: KEY, authorization: 'Bearer user-token' }) });
    expect(sent).toHaveLength(1);
  });
});
