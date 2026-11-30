import { assert, assertEquals } from '@std/assert';
import { withErrorReporting } from './report-error.ts';

const USER = '0b6a8f7e-3c2d-4e1f-9a8b-7c6d5e4f3a2b';
const b64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const jwt = (payload: unknown) => `${b64url('{"alg":"HS256"}')}.${b64url(JSON.stringify(payload))}.sig`;

/** Captures PostHog sends, the usage-switch lookups (PostgREST) and the promises handed to waitUntil. */
function harness(opts: { key?: string; fetchFails?: boolean; prefs?: () => Response } = {}) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const lookups: { url: string; headers: Record<string, string> }[] = [];
  const pending: Promise<unknown>[] = [];
  const envVars: Record<string, string | undefined> = {
    POSTHOG_SERVER_KEY: opts.key,
    SUPABASE_URL: 'http://db.local',
    SUPABASE_ANON_KEY: 'anon-key',
  };
  const deps = {
    env: { get: (k: string) => envVars[k] },
    fetch: (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes('/rest/v1/')) {
        lookups.push({ url: String(url), headers: init?.headers as Record<string, string> });
        return Promise.resolve(opts.prefs ? opts.prefs() : Response.json([]));
      }
      calls.push({ url: String(url), body: JSON.parse(init?.body as string) as Record<string, unknown> });
      return opts.fetchFails ? Promise.reject(new Error('down')) : Promise.resolve(new Response('{}'));
    },
    waitUntil: (p: Promise<unknown>) => {
      pending.push(p);
    },
  };
  return { calls, lookups, deps, settle: () => Promise.all(pending) };
}

const request = (headers: Record<string, string> = {}) =>
  new Request('http://localhost/send-invite', { method: 'POST', headers, body: '{"email":"luca@example.com"}' });

Deno.test('withErrorReporting: a throwing handler answers 500 and reports once, without the message', async () => {
  const { calls, deps, settle } = harness({ key: 'phc_x' });
  const handler = withErrorReporting(
    'fn:send-invite',
    () => Promise.reject(new TypeError('luca@example.com not found')),
    deps,
  );
  const res = await handler(
    request({ Authorization: `Bearer ${jwt({ sub: USER, email: 'luca@example.com' })}`, 'x-posthog-session-id': 'sess-1' }),
  );
  assertEquals(res.status, 500);
  assertEquals(await res.text(), 'Internal Server Error');
  await settle();
  assertEquals(calls.length, 1);
  assertEquals(calls[0].url, 'https://us.i.posthog.com/i/v0/e/');
  assertEquals(calls[0].body, {
    api_key: 'phc_x',
    event: '$exception',
    distinct_id: USER,
    properties: {
      $exception_list: [{ type: 'TypeError', value: 'server_error' }],
      code: 'server_error',
      where: 'fn:send-invite',
      $session_id: 'sess-1',
    },
  });
  assert(!JSON.stringify(calls).includes('luca'));
});

Deno.test('withErrorReporting: a 5xx response is reported and passed through unchanged', async () => {
  const { calls, deps, settle } = harness({ key: 'phc_x' });
  const handler = withErrorReporting(
    'fn:send-push',
    () => Promise.resolve(Response.json({ error: 'Something went wrong.' }, { status: 500 })),
    deps,
  );
  const res = await handler(request());
  assertEquals(res.status, 500);
  assertEquals(await res.json(), { error: 'Something went wrong.' });
  await settle();
  assertEquals(calls.length, 1);
  assertEquals(calls[0].body.distinct_id, 'server');
  assertEquals((calls[0].body.properties as Record<string, unknown>).where, 'fn:send-push');
  assertEquals((calls[0].body.properties as Record<string, unknown>).$exception_list, [
    { type: 'ActionFailed', value: 'server_error' },
  ]);
});

Deno.test('withErrorReporting: a 200 or 4xx response sends nothing', async () => {
  const { calls, deps, settle } = harness({ key: 'phc_x' });
  for (const status of [200, 400, 401, 404]) {
    const res = await withErrorReporting('fn:a', () => Promise.resolve(new Response('ok', { status })), deps)(request());
    assertEquals(res.status, status);
  }
  await settle();
  assertEquals(calls.length, 0);
});

Deno.test('withErrorReporting: no key means no fetch', async () => {
  const { calls, deps, settle } = harness();
  const res = await withErrorReporting('fn:a', () => Promise.reject(new Error('x')), deps)(request());
  assertEquals(res.status, 500);
  await settle();
  assertEquals(calls.length, 0);
});

Deno.test('withErrorReporting: a failing send leaves the response unaffected', async () => {
  const { calls, deps, settle } = harness({ key: 'phc_x', fetchFails: true });
  const res = await withErrorReporting('fn:a', () => Promise.reject(new Error('x')), deps)(request());
  assertEquals(res.status, 500);
  await settle();
  assertEquals(calls.length, 1);

  const ok = await withErrorReporting(
    'fn:a',
    () => Promise.resolve(Response.json({ ok: true }, { status: 503 })),
    { ...deps, fetch: () => { throw new Error('sync throw'); } },
  )(request());
  assertEquals(ok.status, 503);
});

Deno.test('withErrorReporting: a garbage bearer token falls back to server', async () => {
  const { calls, deps, settle } = harness({ key: 'phc_x' });
  for (const auth of ['Bearer not.a.jwt', 'Bearer x', `Bearer ${jwt({ sub: 'luca@example.com' })}`, 'Basic abc']) {
    await withErrorReporting('fn:a', () => Promise.reject(new Error('x')), deps)(request({ Authorization: auth }));
  }
  await settle();
  assertEquals(calls.map((c) => c.body.distinct_id), ['server', 'server', 'server', 'server']);
  assert(!JSON.stringify(calls).includes('luca'));
});

Deno.test('withErrorReporting: without waitUntil the send still runs in the background', async () => {
  const { calls, deps } = harness({ key: 'phc_x', fetchFails: true });
  const res = await withErrorReporting('fn:a', () => Promise.reject(new Error('x')), { ...deps, waitUntil: undefined })(
    request(),
  );
  assertEquals(res.status, 500);
  await new Promise((r) => setTimeout(r, 0));
  assertEquals(calls.length, 1);
});

Deno.test('withErrorReporting: ignoreStatus skips an expected status but still reports other 5xx and throws', async () => {
  const { calls, deps, settle } = harness({ key: 'phc_x' });
  const opts = { ...deps, ignoreStatus: [503] };
  const notConfigured = await withErrorReporting(
    'fn:send-push',
    () => Promise.resolve(Response.json({ error: 'APNs is not configured' }, { status: 503 })),
    opts,
  )(request());
  assertEquals(notConfigured.status, 503);
  await settle();
  assertEquals(calls.length, 0);

  await withErrorReporting('fn:send-push', () => Promise.resolve(new Response('x', { status: 500 })), opts)(request());
  await withErrorReporting('fn:send-push', () => Promise.reject(new Error('x')), opts)(request());
  await settle();
  assertEquals(calls.length, 2);
});

Deno.test('withErrorReporting: anonymous never sends the user id and skips the person profile', async () => {
  const { calls, deps, settle } = harness({ key: 'phc_x' });
  const auth = { Authorization: `Bearer ${jwt({ sub: USER })}` };
  await withErrorReporting('fn:delete-account', () => Promise.reject(new Error('x')), { ...deps, anonymous: true })(
    request(auth),
  );
  await withErrorReporting(
    'fn:delete-account',
    () => Promise.resolve(new Response('x', { status: 500 })),
    { ...deps, anonymous: true },
  )(request(auth));
  await settle();
  assertEquals(calls.length, 2);
  for (const call of calls) {
    assertEquals(call.body.distinct_id, 'server');
    assertEquals((call.body.properties as Record<string, unknown>).$process_person_profile, false);
  }
  assert(!JSON.stringify(calls).includes(USER));
});

Deno.test("withErrorReporting: reads the caller's usage switch with their own token before sending", async () => {
  const { calls, lookups, deps, settle } = harness({ key: 'phc_x' });
  const token = jwt({ sub: USER });
  await withErrorReporting('fn:a', () => Promise.reject(new Error('x')), deps)(request({ Authorization: `Bearer ${token}` }));
  await settle();
  assertEquals(lookups.length, 1);
  assertEquals(lookups[0].url, 'http://db.local/rest/v1/privacy_prefs?select=share_usage&limit=1');
  assertEquals(lookups[0].headers.Authorization, `Bearer ${token}`);
  assertEquals(lookups[0].headers.apikey, 'anon-key');
  assertEquals(calls.length, 1);
  assertEquals(calls[0].body.distinct_id, USER);
});

Deno.test('withErrorReporting: a caller who switched usage statistics off is not reported', async () => {
  const { calls, deps, settle } = harness({ key: 'phc_x', prefs: () => Response.json([{ share_usage: false }]) });
  const auth = { Authorization: `Bearer ${jwt({ sub: USER })}`, 'x-posthog-session-id': 'sess-1' };
  await withErrorReporting('fn:a', () => Promise.reject(new Error('x')), deps)(request(auth));
  await withErrorReporting('fn:a', () => Promise.resolve(new Response('x', { status: 500 })), deps)(request(auth));
  await settle();
  assertEquals(calls.length, 0);
});

Deno.test('withErrorReporting: an unreadable switch sends the error without the person or session', async () => {
  const { calls, deps, settle } = harness({ key: 'phc_x', prefs: () => new Response('{}', { status: 401 }) });
  const auth = { Authorization: `Bearer ${jwt({ sub: USER })}`, 'x-posthog-session-id': 'sess-1' };
  await withErrorReporting('fn:a', () => Promise.reject(new Error('x')), deps)(request(auth));
  await settle();
  assertEquals(calls.length, 1);
  assertEquals(calls[0].body.distinct_id, 'server');
  const props = calls[0].body.properties as Record<string, unknown>;
  assertEquals(props.$session_id, undefined);
  assertEquals(props.$process_person_profile, false);
  assert(!JSON.stringify(calls).includes(USER));
});

Deno.test('withErrorReporting: no caller (or anonymous) means no lookup', async () => {
  const { lookups, deps, settle } = harness({ key: 'phc_x' });
  await withErrorReporting('fn:a', () => Promise.reject(new Error('x')), deps)(request());
  await withErrorReporting('fn:a', () => Promise.reject(new Error('x')), { ...deps, anonymous: true })(
    request({ Authorization: `Bearer ${jwt({ sub: USER })}` }),
  );
  await settle();
  assertEquals(lookups.length, 0);
});

Deno.test('withErrorReporting: the same failure is sent at most once a minute (rate limit)', async () => {
  const { calls, deps, settle } = harness({ key: 'phc_x' });
  const wrapped = withErrorReporting('fn:a', () => Promise.reject(new Error('x')), deps);
  for (let i = 0; i < 5; i++) assertEquals((await wrapped(request())).status, 500);
  const failing = withErrorReporting('fn:b', () => Promise.resolve(new Response('x', { status: 502 })), deps);
  for (let i = 0; i < 3; i++) await failing(request());
  await settle();
  assertEquals(calls.length, 2);
});
