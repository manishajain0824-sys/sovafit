import { beforeEach, describe, expect, it } from 'vitest';
import { SESSION_STEP_COOKIE, TRUSTED_DEVICE_COOKIE, sessionStepToken, trustedDeviceToken } from '@/lib/coach-security/tokens';
import { handleVouch, vouch, type VouchConfig } from './vouch';
import { vouchConfig } from './vouch-config';

// POST /api/vouch (worker.ts): the coach-site sign-in rule applied without Next.js, then the database vouch. These
// tests pin the security semantics: no session, a bad or missing two-step cookie, another coach's cookie, a token Auth
// refuses, a non-coach, a cross-site request or a missing secret are all refused, and nothing is ever written then.

const SECRET = 'unit-test-secret-unit-test-secret-1234';
const URL_ = 'https://proj.supabase.co';
const ORIGIN = 'https://coach.sovafit.app';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const SID_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SID_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NOW = Date.parse('2026-12-01T12:00:00Z');
const NOW_S = Math.floor(NOW / 1000);

const config: VouchConfig = { supabaseUrl: URL_, supabasePublicKey: 'sb_publishable_x', secretKey: 'sb_secret_x', trustedDeviceSecret: SECRET };

const b64url = (s: string) => Buffer.from(s).toString('base64url');
/** An unsigned-looking JWT: the handler never trusts it by itself, Auth (faked below) accepts or refuses it. */
function jwt(sub: string, sid: string, extra: Record<string, unknown> = {}) {
  const payload = { sub, session_id: sid, aal: 'aal2', amr: [{ method: 'totp', timestamp: NOW_S - 60 }, { method: 'password', timestamp: NOW_S - 90 }], ...extra };
  return `${b64url('{"alg":"ES256"}')}.${b64url(JSON.stringify(payload))}.sig`;
}
const sessionCookie = (token: string) => `sb-proj-auth-token=base64-${b64url(JSON.stringify({ access_token: token, refresh_token: 'r' }))}`;

type Db = {
  authUser: string | null;
  members: unknown[];
  security: unknown[];
  vouchRows: unknown[];
  sessionOk: boolean;
  failPath?: string;
};
let db: Db;
let calls: { url: string; method: string; headers: Record<string, string>; body?: string }[];

const fakeFetch = ((input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = input instanceof Request ? input.url : input.toString();
  const method = init?.method ?? 'GET';
  const headers = Object.fromEntries(new Headers(init?.headers).entries());
  calls.push({ url, method, headers, ...(typeof init?.body === 'string' ? { body: init.body } : {}) });
  const reply = (status: number, body: unknown) => Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status }));
  if (db.failPath && url.includes(db.failPath)) return reply(500, { message: 'boom' });
  if (url.startsWith(`${URL_}/auth/v1/user`)) return db.authUser ? reply(200, { id: db.authUser }) : reply(401, { msg: 'bad jwt' });
  if (url.includes('/rest/v1/workspace_members')) return reply(200, db.members);
  if (url.includes('/rest/v1/coach_security')) return reply(200, db.security);
  if (url.includes('/rest/v1/rpc/coach_session_ok')) return reply(200, db.sessionOk);
  if (url.includes('/rest/v1/coach_secure_sessions') && method === 'GET') return reply(200, db.vouchRows);
  if (url.includes('/rest/v1/coach_secure_sessions')) return reply(201, undefined);
  return reply(404, null);
}) as typeof fetch;

function post(cookie: string, headers: Record<string, string> = {}) {
  return new Request(`${ORIGIN}/api/vouch`, { method: 'POST', headers: { origin: ORIGIN, 'sec-fetch-site': 'same-origin', cookie, ...headers } });
}
const checked = (uid: string, sid: string) => sessionStepToken(SECRET, uid, sid, 'checked', NOW_S);
const writes = () => calls.filter((c) => c.method !== 'GET' && !c.url.includes('/rpc/'));

beforeEach(() => {
  calls = [];
  db = {
    authUser: A,
    members: [{ workspace_id: 'ws1' }],
    security: [{ device_epoch: 0, epoch_at: null, epoch_keep_session: null, codes_generated_at: '2026-11-21T00:00:00Z', totp_factor_id: 'f1' }],
    vouchRows: [],
    sessionOk: false,
  };
});

describe('vouch: a secure coach session', () => {
  it('is vouched for until its session-step cookie runs out, with the service key, for the token\'s own session only', async () => {
    const cookie = `${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`;
    const res = await handleVouch(post(cookie), config, fakeFetch, NOW);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { ok: boolean; expiresAt: string; wrote: boolean };
    expect(body).toMatchObject({ ok: true, wrote: true });
    expect(Date.parse(body.expiresAt)).toBe((NOW_S + 7 * 24 * 3600) * 1000);
    const upsert = writes().find((c) => c.method === 'POST')!;
    expect(upsert.url).toBe(`${URL_}/rest/v1/coach_secure_sessions?on_conflict=session_id`);
    expect(upsert.headers.apikey).toBe('sb_secret_x');
    expect(JSON.parse(upsert.body!)).toEqual({ session_id: SID_A, user_id: A, via: 'totp', auth_at: new Date((NOW_S - 60) * 1000).toISOString(), expires_at: body.expiresAt });
    // The expired-row clean-up is scoped to this coach.
    expect(writes().find((c) => c.method === 'DELETE')!.url).toContain(`user_id=eq.${A}&expires_at=lt.`);
    // Every read is made as the coach (their token), never with the service key.
    for (const c of calls.filter((c) => c.method === 'GET' || c.url.includes('/rpc/'))) {
      expect(c.headers.apikey).toBe('sb_publishable_x');
      expect(c.headers.authorization).toBe(`Bearer ${jwt(A, SID_A)}`);
    }
  });
  it('a trusted device counts (password-only session), until the cookie runs out', async () => {
    const token = jwt(A, SID_A, { aal: 'aal1', amr: [{ method: 'password', timestamp: NOW_S - 60 }] });
    const cookie = `${sessionCookie(token)}; ${TRUSTED_DEVICE_COOKIE}=${await trustedDeviceToken(SECRET, A, 0, NOW_S)}`;
    const r = await vouch(post(cookie), config, fakeFetch, NOW);
    expect(r).toMatchObject({ ok: true, wrote: true, expiresAt: new Date((NOW_S + 30 * 24 * 3600) * 1000).toISOString() });
  });
  it('writes nothing when the database already accepts the session for 5+ more minutes', async () => {
    db.vouchRows = [{ expires_at: new Date(NOW + 60 * 60_000).toISOString() }];
    db.sessionOk = true;
    const cookie = `${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`;
    expect(await vouch(post(cookie), config, fakeFetch, NOW)).toMatchObject({ ok: true, wrote: false });
    expect(writes()).toEqual([]);
  });
  it('rewrites a row the database refuses (an epoch change it didn\'t hear about), if the rule still passes', async () => {
    db.vouchRows = [{ expires_at: new Date(NOW + 60 * 60_000).toISOString() }];
    db.sessionOk = false;
    const cookie = `${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`;
    expect(await vouch(post(cookie), config, fakeFetch, NOW)).toMatchObject({ ok: true, wrote: true });
  });
  it('reads chunked session cookies (@supabase/ssr splits long ones)', async () => {
    const value = `base64-${b64url(JSON.stringify({ access_token: jwt(A, SID_A) }))}`;
    const cookie = `sb-proj-auth-token.0=${value.slice(0, 40)}; sb-proj-auth-token.1=${value.slice(40)}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`;
    expect(await vouch(post(cookie), config, fakeFetch, NOW)).toMatchObject({ ok: true });
  });
});

describe('vouch: refused', () => {
  const refused = async (req: Request, status: number, error: string, cfg = config) => {
    const res = await handleVouch(req, cfg, fakeFetch, NOW);
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ ok: false, error });
    expect(writes()).toEqual([]);
  };

  it('no session cookie', async () => {
    await refused(post(`${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`), 401, 'signed_out');
  });
  it('a token Supabase Auth refuses (forged, expired or signed out)', async () => {
    db.authUser = null;
    await refused(post(`${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`), 401, 'signed_out');
  });
  it('a token whose claims name another user than Auth does (a payload swapped onto a real token)', async () => {
    db.authUser = B;
    await refused(post(`${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`), 401, 'signed_out');
  });
  it('a malformed user or session id (never put into a query)', async () => {
    db.authUser = 'not-a-uuid';
    await refused(post(`${sessionCookie(jwt('not-a-uuid', SID_A))}`), 401, 'signed_out');
  });
  it('no two-step cookie (password only)', async () => {
    await refused(post(sessionCookie(jwt(A, SID_A, { aal: 'aal1', amr: [{ method: 'password', timestamp: NOW_S - 60 }] }))), 403, 'not_secure');
  });
  it('an AAL2 session without the site\'s own code step ("checked" cookie)', async () => {
    await refused(post(sessionCookie(jwt(A, SID_A))), 403, 'not_secure');
  });
  it('a session-step cookie with a bad signature', async () => {
    const good = await checked(A, SID_A);
    const forged = `${good.split('.')[0]}.${b64url('x'.repeat(32))}`;
    await refused(post(`${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${forged}`), 403, 'not_secure');
  });
  it('a session-step cookie signed with another secret', async () => {
    const other = await sessionStepToken('another-secret-another-secret-123456', A, SID_A, 'checked', NOW_S);
    await refused(post(`${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${other}`), 403, 'not_secure');
  });
  it('another coach\'s session: their session-step cookie with my token', async () => {
    await refused(post(`${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(B, SID_B)}`), 403, 'not_secure');
  });
  it('my own cookie from another of my sessions', async () => {
    await refused(post(`${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_B)}`), 403, 'not_secure');
  });
  it('another coach\'s trusted-device cookie', async () => {
    const token = jwt(A, SID_A, { aal: 'aal1', amr: [{ method: 'password', timestamp: NOW_S - 60 }] });
    await refused(post(`${sessionCookie(token)}; ${TRUSTED_DEVICE_COOKIE}=${await trustedDeviceToken(SECRET, B, 0, NOW_S)}`), 403, 'not_secure');
  });
  it('a trusted-device cookie from before "Sign out everywhere" (old device epoch)', async () => {
    db.security = [{ device_epoch: 1, epoch_at: new Date(NOW - 3600_000).toISOString(), epoch_keep_session: null, codes_generated_at: 'x', totp_factor_id: null }];
    const token = jwt(A, SID_A, { aal: 'aal1', amr: [{ method: 'password', timestamp: NOW_S - 60 }] });
    await refused(post(`${sessionCookie(token)}; ${TRUSTED_DEVICE_COOKIE}=${await trustedDeviceToken(SECRET, A, 0, NOW_S)}`), 403, 'not_secure');
  });
  it('a session signed in before the last "Sign out everywhere" (stale)', async () => {
    db.security = [{ device_epoch: 1, epoch_at: new Date(NOW - 30_000).toISOString(), epoch_keep_session: null, codes_generated_at: 'x', totp_factor_id: 'f' }];
    await refused(post(`${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`), 403, 'not_secure');
  });
  it('recovery codes not saved yet (set-up unfinished)', async () => {
    db.security = [];
    await refused(post(`${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`), 403, 'not_secure');
  });
  it('not a coach (no owner or staff membership)', async () => {
    db.members = [];
    await refused(post(`${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`), 403, 'not_a_coach');
  });
  it('another site posting (Origin missing, foreign, or Sec-Fetch-Site cross-site)', async () => {
    const cookie = `${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`;
    await refused(new Request(`${ORIGIN}/api/vouch`, { method: 'POST', headers: { cookie } }), 403, 'forbidden');
    await refused(post(cookie, { origin: 'https://evil.example' }), 403, 'forbidden');
    await refused(post(cookie, { 'sec-fetch-site': 'cross-site' }), 403, 'forbidden');
    expect(calls).toEqual([]);
  });
  it('anything but POST', async () => {
    const res = await handleVouch(new Request(`${ORIGIN}/api/vouch`, { headers: { origin: ORIGIN } }), config, fakeFetch, NOW);
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
  });
  it('fails closed without the cookie secret or the secret key', async () => {
    const cookie = `${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`;
    await refused(post(cookie), 503, 'unavailable', { ...config, trustedDeviceSecret: null });
    await refused(post(cookie), 503, 'unavailable', { ...config, trustedDeviceSecret: 'short' });
    await refused(post(cookie), 503, 'unavailable', { ...config, secretKey: null });
  });
  it('fails closed when a read fails (never vouches on a guess)', async () => {
    db.failPath = '/rest/v1/coach_security';
    await refused(post(`${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`), 503, 'unavailable');
  });
  it('reports a failed write as unavailable', async () => {
    db.failPath = 'on_conflict=session_id';
    const res = await handleVouch(post(`${sessionCookie(jwt(A, SID_A))}; ${SESSION_STEP_COOKIE}=${await checked(A, SID_A)}`), config, fakeFetch, NOW);
    expect(res.status).toBe(503);
  });
});

describe('vouchConfig', () => {
  const pub = { supabaseUrl: URL_, supabasePublicKey: 'sb_publishable_x' };
  it('reads the secret key (or the legacy one) and the cookie secret from the Worker env', () => {
    expect(vouchConfig({ SUPABASE_SECRET_KEY: 'sb_secret_abc', TRUSTED_DEVICE_SECRET: SECRET }, pub)).toEqual({ ...pub, secretKey: 'sb_secret_abc', trustedDeviceSecret: SECRET });
  });
  it('never uses a public key as the secret one', () => {
    expect(vouchConfig({ SUPABASE_SECRET_KEY: 'sb_publishable_abc' }, pub).secretKey).toBeNull();
    expect(vouchConfig({}, pub)).toMatchObject({ secretKey: null, trustedDeviceSecret: null });
  });
});
