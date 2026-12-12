import { describe, expect, it, vi } from 'vitest';
import { applyUsageSharing, fetchUsageSharing, usageSharingFromRows } from '../../src/analytics/usage-sharing';

type FetchMock = (url: string, init?: RequestInit) => Promise<Pick<Response, 'ok' | 'json'>>;

// The code under test only reads ok and json(), so the mock type says exactly that (the undici and DOM Response types differ).
const jsonResponse = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });

const USER = '0b6a8f7e-3c2d-4e1f-9a8b-7c6d5e4f3a2b';

describe('usageSharingFromRows', () => {
  it('no row means sharing is on (the default for everyone before the switch existed)', () => {
    expect(usageSharingFromRows([])).toBe('on');
  });
  it('reads the switch', () => {
    expect(usageSharingFromRows([{ share_usage: true }])).toBe('on');
    expect(usageSharingFromRows([{ share_usage: false }])).toBe('off');
  });
  it('anything else is unknown', () => {
    for (const rows of [null, undefined, {}, 'x', [{}], [null], [{ share_usage: 'false' }]]) expect(usageSharingFromRows(rows)).toBe('unknown');
  });
});

describe('fetchUsageSharing', () => {
  const base = { supabaseUrl: 'https://db.example.co/', apiKey: 'sb_publishable_x', accessToken: 'jwt' };

  it("asks PostgREST for the caller's own row with their token", async () => {
    const fetchImpl = vi.fn<FetchMock>(() => Promise.resolve(jsonResponse([{ share_usage: false }])));
    await expect(fetchUsageSharing({ ...base, fetchImpl })).resolves.toBe('off');
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://db.example.co/rest/v1/privacy_prefs?select=share_usage&limit=1');
    expect(init?.headers).toMatchObject({ apikey: 'sb_publishable_x', Authorization: 'Bearer jwt' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('drops any number of trailing slashes from the project URL', async () => {
    const fetchImpl = vi.fn<FetchMock>(() => Promise.resolve(jsonResponse([])));
    await fetchUsageSharing({ ...base, supabaseUrl: 'https://db.example.co///', fetchImpl });
    await fetchUsageSharing({ ...base, supabaseUrl: 'https://db.example.co', fetchImpl });
    expect(fetchImpl.mock.calls.map((c) => c[0])).toEqual([
      'https://db.example.co/rest/v1/privacy_prefs?select=share_usage&limit=1',
      'https://db.example.co/rest/v1/privacy_prefs?select=share_usage&limit=1',
    ]);
  });

  it('no row: on', async () => {
    await expect(fetchUsageSharing({ ...base, fetchImpl: () => Promise.resolve(jsonResponse([])) })).resolves.toBe('on');
  });

  it('unknown without a token, URL or key, on an HTTP error, a network error or bad JSON', async () => {
    const never = vi.fn(() => Promise.resolve(jsonResponse([])));
    await expect(fetchUsageSharing({ ...base, accessToken: null, fetchImpl: never })).resolves.toBe('unknown');
    await expect(fetchUsageSharing({ ...base, supabaseUrl: undefined, fetchImpl: never })).resolves.toBe('unknown');
    await expect(fetchUsageSharing({ ...base, apiKey: '', fetchImpl: never })).resolves.toBe('unknown');
    expect(never).not.toHaveBeenCalled();
    await expect(fetchUsageSharing({ ...base, fetchImpl: () => Promise.resolve(new Response('{}', { status: 401 })) })).resolves.toBe('unknown');
    await expect(fetchUsageSharing({ ...base, fetchImpl: () => Promise.reject(new Error('down')) })).resolves.toBe('unknown');
    await expect(fetchUsageSharing({ ...base, fetchImpl: () => Promise.resolve(new Response('not json')) })).resolves.toBe('unknown');
  });
});

describe('applyUsageSharing', () => {
  const input = { code: 'server_error', where: 'fn:send-push', distinctId: USER, sessionId: 'sess-1' };
  it('off: nothing is sent', () => expect(applyUsageSharing(input, 'off')).toBeNull());
  it('unknown: sent without the person', () =>
    expect(applyUsageSharing(input, 'unknown')).toEqual({ ...input, distinctId: null, sessionId: null }));
  it('on: unchanged', () => expect(applyUsageSharing(input, 'on')).toBe(input));
});
