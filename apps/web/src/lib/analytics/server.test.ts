import { buildServerErrorEvent } from '@caltracker/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const USER = '0b6a8f7e-3c2d-4e1f-9a8b-7c6d5e4f3a2b';
const after = vi.fn<(task: () => Promise<void>) => void>();
const headerGet = vi.fn<(name: string) => string | null>();

vi.mock('next/server', () => ({ after: (task: () => Promise<void>) => after(task) }));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve({ get: (name: string) => headerGet(name) }) }));
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: () => Promise.reject(new Error('reportServerError must not call Supabase Auth')),
}));

const { isNextControlFlow, reportRequestError, reportServerError, resetServerErrorLimiter, scrubRoutePath, send, userIdFromCookieHeader } =
  await import('./server');

const b64url = (s: string) => Buffer.from(s).toString('base64url');
const jwt = (sub: string) => `${b64url('{"alg":"HS256"}')}.${b64url(JSON.stringify({ sub, email: 'luca@example.com' }))}.sig`;
type FetchMock = { mock: { calls: Parameters<typeof fetch>[] } };
const isLookup = (url: unknown) => String(url).includes('/rest/v1/privacy_prefs');
/** The PostHog send (the usage-switch lookup, a PostgREST GET, is left out). */
const rawBody = (f: FetchMock) => f.mock.calls.find((c) => !isLookup(c[0]))![1]?.body as string;
const sends = (f: FetchMock) => f.mock.calls.filter((c) => !isLookup(c[0]));
/** fetch that answers the usage-switch lookup with these rows (no row = sharing on) and PostHog with {}. */
const fetchFor = (rows: unknown = []) =>
  vi.fn<typeof fetch>((url) => Promise.resolve(isLookup(url) ? Response.json(rows) : new Response('{}')));
const sentBody = (f: FetchMock) => JSON.parse(rawBody(f)) as Record<string, unknown>;
const event = buildServerErrorEvent({ code: 'assign_save_failed', where: 'action:assign', distinctId: USER });

beforeEach(() => {
  resetServerErrorLimiter();
  after.mockReset();
  headerGet.mockReset();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://db.local');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
});
afterEach(() => vi.unstubAllEnvs());

describe('send', () => {
  it('never calls fetch without a key', async () => {
    vi.stubEnv('POSTHOG_SERVER_KEY', '');
    const fetchImpl = vi.fn<typeof fetch>();
    await send(event, { fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('resolves when fetch rejects or throws', async () => {
    await expect(send(event, { key: 'phc_x', fetchImpl: () => Promise.reject(new Error('down')) })).resolves.toBeUndefined();
    await expect(
      send(event, {
        key: 'phc_x',
        fetchImpl: () => {
          throw new Error('sync');
        },
      }),
    ).resolves.toBeUndefined();
    await expect(send(event, { key: 'phc_x', host: 'not a url' })).resolves.toBeUndefined();
  });

  it('posts only the builder fields plus the key, to the capture endpoint with a timeout', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(new Response('{}')));
    await send(event, { key: 'phc_x', host: 'https://eu.i.posthog.com/', fetchImpl });
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://eu.i.posthog.com/i/v0/e/');
    expect(init?.method).toBe('POST');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init?.body as string)).toEqual({ api_key: 'phc_x', ...event });
  });

  it('reads key and host from the environment, defaulting to the US host', async () => {
    vi.stubEnv('POSTHOG_SERVER_KEY', 'phc_env');
    vi.stubEnv('POSTHOG_HOST', '');
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(new Response('{}')));
    await send(event, { fetchImpl });
    expect(fetchImpl.mock.calls[0]![0]).toBe('https://us.i.posthog.com/i/v0/e/');
    expect(sentBody(fetchImpl).api_key).toBe('phc_env');
  });
});

describe('reportServerError', () => {
  it('does nothing without a key', () => {
    vi.stubEnv('POSTHOG_SERVER_KEY', '');
    reportServerError({ code: 'assign_save_failed', where: 'action:assign' });
    expect(after).not.toHaveBeenCalled();
  });

  it('schedules the send with after(), with the user id from the auth cookie (no network) and the session header, no message', async () => {
    vi.stubEnv('POSTHOG_SERVER_KEY', 'phc_x');
    const fetchMock = fetchFor();
    vi.stubGlobal('fetch', fetchMock);
    const cookie = `sb-abc-auth-token=base64-${b64url(JSON.stringify({ access_token: jwt(USER) }))}`;
    headerGet.mockImplementation((name) => (name === 'x-posthog-session-id' ? 'sess-123' : name === 'cookie' ? cookie : null));

    reportServerError({ error: new Error('luca@example.com'), code: 'assign_save_failed', where: 'action:assign.assignProgram' });
    expect(after).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
    await after.mock.calls[0]![0]();

    const body = rawBody(fetchMock);
    expect(body).not.toContain('luca');
    expect(JSON.parse(body)).toEqual({
      api_key: 'phc_x',
      event: '$exception',
      distinct_id: USER,
      properties: {
        $exception_list: [{ type: 'Error', value: 'assign_save_failed' }],
        code: 'assign_save_failed',
        where: 'action:assign.assignProgram',
        $session_id: 'sess-123',
      },
    });
    vi.unstubAllGlobals();
  });

  it('never throws when after() throws, the cookie is junk or fetch fails', async () => {
    vi.stubEnv('POSTHOG_SERVER_KEY', 'phc_x');
    after.mockImplementationOnce(() => {
      throw new Error('outside request scope');
    });
    expect(() => reportServerError({ code: 'x_failed', where: 'action:a' })).not.toThrow();

    const fetchMock = vi.fn<typeof fetch>(() => Promise.reject(new Error('down')));
    vi.stubGlobal('fetch', fetchMock);
    headerGet.mockImplementation((name) => (name === 'cookie' ? 'sb-abc-auth-token=base64-!!!' : null));
    reportServerError({ code: 'x_failed', where: 'action:a' });
    await expect(after.mock.calls.at(-1)![0]()).resolves.toBeUndefined();
    expect(sentBody(fetchMock).distinct_id).toBe('server');
    vi.unstubAllGlobals();
  });
});

describe('usage statistics switch (privacy_prefs)', () => {
  const token = jwt(USER);
  const cookie = `sb-abc-auth-token=base64-${b64url(JSON.stringify({ access_token: token }))}`;

  it('reads the switch with the coach\'s own token before reporting', async () => {
    vi.stubEnv('POSTHOG_SERVER_KEY', 'phc_x');
    const fetchMock = fetchFor([{ share_usage: true }]);
    vi.stubGlobal('fetch', fetchMock);
    headerGet.mockImplementation((name) => (name === 'cookie' ? cookie : null));
    reportServerError({ code: 'x_failed', where: 'action:a' });
    await after.mock.calls[0]![0]();
    const lookup = fetchMock.mock.calls.find((c) => isLookup(c[0]))!;
    expect(lookup[0]).toBe('http://db.local/rest/v1/privacy_prefs?select=share_usage&limit=1');
    expect(lookup[1]?.headers).toMatchObject({ apikey: 'sb_publishable_test', Authorization: `Bearer ${token}` });
    expect(sentBody(fetchMock).distinct_id).toBe(USER);
    vi.unstubAllGlobals();
  });

  it('switched off: neither reportServerError nor reportRequestError sends anything', async () => {
    vi.stubEnv('POSTHOG_SERVER_KEY', 'phc_x');
    const fetchMock = fetchFor([{ share_usage: false }]);
    vi.stubGlobal('fetch', fetchMock);
    headerGet.mockImplementation((name) => (name === 'cookie' ? cookie : name === 'x-posthog-session-id' ? 's1' : null));
    reportServerError({ code: 'x_failed', where: 'action:a' });
    await after.mock.calls[0]![0]();
    expect(sends(fetchMock)).toHaveLength(0);

    const fetchImpl = fetchFor([{ share_usage: false }]);
    await reportRequestError(new Error('x'), { headers: { cookie } }, { routeType: 'action', routePath: '/page' }, { key: 'phc_x', fetchImpl });
    expect(sends(fetchImpl)).toHaveLength(0);
    vi.unstubAllGlobals();
  });

  it('switch unreadable: the error is sent without the person or session', async () => {
    const fetchImpl = vi.fn<typeof fetch>((url) =>
      isLookup(url) ? Promise.reject(new Error('db down')) : Promise.resolve(new Response('{}')),
    );
    await reportRequestError(
      new Error('x'),
      { headers: { cookie, 'x-posthog-session-id': 'sess-1' } },
      { routeType: 'action', routePath: '/page' },
      { key: 'phc_x', fetchImpl },
    );
    const body = sentBody(fetchImpl);
    expect(body.distinct_id).toBe('server');
    expect((body.properties as Record<string, unknown>).$session_id).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(USER);
  });

  it('no signed-in person: no lookup', async () => {
    const fetchImpl = fetchFor();
    await reportRequestError(new Error('x'), { headers: {} }, { routeType: 'action', routePath: '/page' }, { key: 'phc_x', fetchImpl });
    expect(fetchImpl.mock.calls.filter((c) => isLookup(c[0]))).toHaveLength(0);
    expect(sends(fetchImpl)).toHaveLength(1);
  });
});

describe('userIdFromCookieHeader', () => {
  const session = (sub: string) => JSON.stringify({ access_token: jwt(sub), user: { email: 'luca@example.com' } });

  it('reads sub from a base64 cookie, whole or chunked', () => {
    const value = `base64-${b64url(session(USER))}`;
    expect(userIdFromCookieHeader(`a=1; sb-abc-auth-token=${value}`)).toBe(USER);
    const chunked = `sb-abc-auth-token.0=${value.slice(0, 50)}; sb-abc-auth-token.1=${value.slice(50)}`;
    expect(userIdFromCookieHeader(chunked)).toBe(USER);
  });

  it('reads a url-encoded JSON cookie', () => {
    expect(userIdFromCookieHeader(`sb-abc-auth-token=${encodeURIComponent(session(USER))}`)).toBe(USER);
  });

  it('returns null for missing or garbage cookies', () => {
    for (const h of [null, '', 'a=1', 'sb-abc-auth-token=base64-!!!', 'sb-abc-auth-token=%7B%7D', 'sb-abc-auth-token=%E0%A4%A']) {
      expect(userIdFromCookieHeader(h)).toBeNull();
    }
  });
});

describe('scrubRoutePath', () => {
  it('drops route groups, parallel slots and the page suffix', () => {
    expect(scrubRoutePath('/(coach)/clients/[clientId]/training/page')).toBe('clients/[clientId]/training');
    expect(scrubRoutePath('/(coach)/page')).toBe('/');
    expect(scrubRoutePath('/(coach)/@modal/x/page')).toBe('x');
    expect(scrubRoutePath('/a b/page?q=luca')).toBe('a_b');
  });

  it('strips only a whole trailing page segment', () => {
    expect(scrubRoutePath('/x/homepage/page')).toBe('x/homepage');
    expect(scrubRoutePath('/x/homepage')).toBe('x/homepage');
    expect(scrubRoutePath('/page/settings/page')).toBe('page/settings');
  });
});

describe('reportRequestError (onRequestError)', () => {
  const request = (headers: Record<string, string>) => ({ headers });

  it('sends a server_error for a thrown action error, with nothing from the error', async () => {
    const fetchImpl = fetchFor();
    const err = Object.assign(new Error('duplicate key luca@example.com'), { digest: '123', body: { name: 'Luca' } });
    await reportRequestError(
      err,
      request({ cookie: `sb-x-auth-token=base64-${b64url(JSON.stringify({ access_token: jwt(USER) }))}`, 'x-posthog-session-id': 'sess-1' }),
      { routeType: 'action', routePath: '/(coach)/clients/[clientId]/training/page' },
      { key: 'phc_x', fetchImpl },
    );
    const body = rawBody(fetchImpl);
    expect(body).not.toMatch(/luca|Luca|duplicate|digest/);
    expect(JSON.parse(body)).toEqual({
      api_key: 'phc_x',
      event: '$exception',
      distinct_id: USER,
      properties: {
        $exception_list: [{ type: 'Error', value: 'server_error' }],
        code: 'server_error',
        where: 'action:clients/[clientId]/training',
        $session_id: 'sess-1',
      },
    });
  });

  it('reports render and route handler errors, ignores proxy errors, and never throws', async () => {
    const fetchImpl = fetchFor();
    await reportRequestError(new Error('x'), request({}), { routeType: 'render', routePath: '/(coach)/clients/page' }, { key: 'phc_x', fetchImpl });
    expect(sentBody(fetchImpl).properties).toMatchObject({ where: 'render:clients', code: 'server_error' });
    await reportRequestError(new TypeError('x'), request({}), { routeType: 'route', routePath: '/auth/callback/route' }, { key: 'phc_x', fetchImpl });
    expect((JSON.parse(sends(fetchImpl)[1]![1]?.body as string) as { properties: { where: string } }).properties.where).toBe('route:auth/callback/route');
    await reportRequestError(new Error('x'), request({}), { routeType: 'proxy', routePath: '/' }, { key: 'phc_x', fetchImpl });
    expect(sends(fetchImpl)).toHaveLength(2);
    const failing = vi.fn<typeof fetch>(() => Promise.reject(new Error('down')));
    await expect(
      reportRequestError(new Error('x'), request({}), { routeType: 'action', routePath: '/page' }, { key: 'phc_x', fetchImpl: failing }),
    ).resolves.toBeUndefined();
  });

  it("skips Next's redirect / notFound control flow", async () => {
    const fetchImpl = fetchFor();
    for (const digest of ['NEXT_REDIRECT;replace;/sign-in;307;', 'NEXT_HTTP_ERROR_FALLBACK;404', 'DYNAMIC_SERVER_USAGE']) {
      expect(isNextControlFlow(Object.assign(new Error('x'), { digest }))).toBe(true);
      await reportRequestError(Object.assign(new Error('x'), { digest }), request({}), { routeType: 'render', routePath: '/page' }, { key: 'phc_x', fetchImpl });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(isNextControlFlow(Object.assign(new Error('x'), { digest: '4096' }))).toBe(false);
  });

  it('sends the same failure at most once a minute (rate limit)', async () => {
    const fetchImpl = fetchFor();
    for (let i = 0; i < 5; i++) {
      await reportRequestError(new Error('x'), request({}), { routeType: 'render', routePath: '/a/page' }, { key: 'phc_x', fetchImpl });
    }
    await reportRequestError(new TypeError('x'), request({}), { routeType: 'render', routePath: '/a/page' }, { key: 'phc_x', fetchImpl });
    expect(sends(fetchImpl)).toHaveLength(2);
  });

  it('an opted-out coach does not use up the rate limit', async () => {
    const cookie = `sb-x-auth-token=base64-${b64url(JSON.stringify({ access_token: jwt(USER) }))}`;
    const off = fetchFor([{ share_usage: false }]);
    await reportRequestError(new Error('x'), request({ cookie }), { routeType: 'render', routePath: '/a/page' }, { key: 'phc_x', fetchImpl: off });
    expect(sends(off)).toHaveLength(0);
    const on = fetchFor();
    await reportRequestError(new Error('x'), request({}), { routeType: 'render', routePath: '/a/page' }, { key: 'phc_x', fetchImpl: on });
    expect(sends(on)).toHaveLength(1);
  });

  describe('request context waitUntil', () => {
    const KEY = Symbol.for('@next/request-context');
    const g = globalThis as unknown as Record<symbol, unknown>;
    afterEach(() => {
      delete g[KEY];
    });

    it('hands the send to the request context waitUntil when there is one', async () => {
      let release!: () => void;
      const fetchImpl = vi.fn<typeof fetch>(
        () => new Promise<Response>((resolve) => (release = () => resolve(new Response('{}')))),
      );
      const waitUntil = vi.fn<(p: Promise<unknown>) => void>();
      g[KEY] = { get: () => ({ waitUntil }) };
      await reportRequestError(new Error('x'), request({}), { routeType: 'action', routePath: '/a/page' }, { key: 'phc_x', fetchImpl });
      expect(waitUntil).toHaveBeenCalledOnce();
      expect(fetchImpl).toHaveBeenCalledOnce();
      release();
      await expect(waitUntil.mock.calls[0]![0]).resolves.toBeUndefined();
    });

    it('awaits the send itself when there is no request context', async () => {
      g[KEY] = { get: () => undefined };
      let done = false;
      const fetchImpl = vi.fn<typeof fetch>(async () => {
        await new Promise((r) => setTimeout(r, 5));
        done = true;
        return new Response('{}');
      });
      await reportRequestError(new Error('x'), request({}), { routeType: 'action', routePath: '/a/page' }, { key: 'phc_x', fetchImpl });
      expect(done).toBe(true);
    });

    it('never throws when the request context getter throws', async () => {
      g[KEY] = {
        get: () => {
          throw new Error('boom');
        },
      };
      const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(new Response('{}')));
      await expect(
        reportRequestError(new Error('x'), request({}), { routeType: 'action', routePath: '/a/page' }, { key: 'phc_x', fetchImpl }),
      ).resolves.toBeUndefined();
      expect(fetchImpl).toHaveBeenCalledOnce();
    });
  });
});
