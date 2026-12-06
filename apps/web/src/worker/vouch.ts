import { decide, lastAuthAt } from '@/lib/coach-security/rule';
import {
  SECURITY_ROW_SELECT,
  buildFacts,
  proofExpiry,
  readSecurityCookiesWith,
  sessionClaims,
  vouchIsFresh,
  type SecurityRow,
} from '@/lib/coach-security/facts';
import { usableSecret } from '@/lib/coach-security/signing';
import { jwtPayload, parseCookies, supabaseAccessToken, supabaseStorageKey } from './cookies';

// POST /api/vouch, answered by worker.ts without loading Next.js (Workers free plan: 10 ms of CPU per request).
//
// The coach pages served as prebuilt shells (src/lib/static-pages.ts SHELL_PAGES) read their data in the browser with
// the coach's own token. The database lets a coach's token reach their workspace only for a session the website has
// vouched for (coach_secure_sessions, 20261121010000_coach_db_enforcement.sql). Server-rendered pages vouch inside
// requireCoach (lib/auth.ts, ensureVouched); a shell page asks here instead (lib/coach-gate). This applies exactly the
// same rule, with the same inputs:
//   * the session: the browser's Supabase session cookie, whose token Supabase Auth itself must accept (GET
//     /auth/v1/user: signature, expiry and a live session), and whose claims (sub, session_id, aal, amr) then feed the
//     rule. A user id that differs from Auth's answer is refused;
//   * coach membership (owner or staff), read as the coach through RLS;
//   * the coach's coach_security row (device epoch, last sign-out-everywhere, recovery codes saved), through RLS;
//   * the two HttpOnly cookies signed with TRUSTED_DEVICE_SECRET (trusted device, session step), signature-checked and
//     bound to this user (and, for the session step, this session);
//   * then lib/coach-security/rule.ts decide(): only a 'secure' verdict is vouched for, until the proof behind it runs
//     out (proofExpiry), exactly as ensureVouched does. A row the database still accepts for 5+ minutes is left alone.
// The write uses the Supabase secret key (PostgREST); the user id and session id come only from the verified token.
// Everything fails closed: a missing secret, an unreadable answer or a refused query is a refusal, never a vouch.

export type VouchConfig = {
  supabaseUrl: string;
  supabasePublicKey: string;
  /** SUPABASE_SECRET_KEY (or the legacy service_role key). */
  secretKey: string | null;
  /** TRUSTED_DEVICE_SECRET. */
  trustedDeviceSecret: string | null;
};

export type VouchResult =
  | { ok: true; expiresAt: string; wrote: boolean }
  | { ok: false; error: 'signed_out' | 'not_a_coach' | 'not_secure' | 'forbidden' | 'unavailable' | 'method' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STATUS: Record<Exclude<VouchResult, { ok: true }>['error'], number> = {
  signed_out: 401,
  not_a_coach: 403,
  not_secure: 403,
  forbidden: 403,
  unavailable: 503,
  method: 405,
};

function json(body: VouchResult): Response {
  const status = body.ok ? 200 : STATUS[body.error];
  const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  if (!body.ok && body.error === 'method') headers.set('Allow', 'POST');
  return new Response(JSON.stringify(body), { status, headers });
}

/** Thrown inside the handler when a Supabase call doesn't answer as expected: the request is refused (503). */
class Unavailable extends Error {}

/**
 * Only the coach site's own pages may ask (a form or fetch from another site is refused). A same-origin fetch always
 * carries Origin on a POST; Sec-Fetch-Site, when the browser sends it, must agree.
 */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin || origin !== new URL(request.url).origin) return false;
  const site = request.headers.get('sec-fetch-site');
  return site === null || site === 'same-origin';
}

/** Headers for a request made with the service key (sb_secret_… goes in apikey only; a legacy JWT also as Bearer). */
export function serviceHeaders(secretKey: string): Record<string, string> {
  return secretKey.startsWith('sb_') ? { apikey: secretKey } : { apikey: secretKey, Authorization: `Bearer ${secretKey}` };
}

export async function vouch(request: Request, config: VouchConfig, fetcher: typeof fetch = fetch, nowMs = Date.now()): Promise<VouchResult> {
  if (request.method !== 'POST') return { ok: false, error: 'method' };
  if (!sameOrigin(request)) return { ok: false, error: 'forbidden' };
  const secretKey = config.secretKey;
  const cookieSecret = usableSecret(config.trustedDeviceSecret ?? undefined) ? config.trustedDeviceSecret : null;
  // Without either secret nothing can be checked or written: refuse (the page then sends the coach to /security,
  // which applies the rule on the server).
  if (!secretKey || !cookieSecret || !config.supabaseUrl || !config.supabasePublicKey) return { ok: false, error: 'unavailable' };

  const cookieHeader = request.headers.get('cookie');
  const jar = parseCookies(cookieHeader);
  const token = supabaseAccessToken(cookieHeader, supabaseStorageKey(config.supabaseUrl));
  if (!token) return { ok: false, error: 'signed_out' };

  const base = config.supabaseUrl.replace(/\/+$/, '');
  const asUser = { apikey: config.supabasePublicKey, Authorization: `Bearer ${token}` };
  const get = async <T,>(path: string): Promise<T> => {
    const res = await fetcher(`${base}${path}`, { headers: { ...asUser, Accept: 'application/json' } });
    if (!res.ok) throw new Unavailable(`${path.split('?')[0]}: ${res.status}`);
    return (await res.json()) as T;
  };

  try {
    // 1. Supabase Auth accepts the token (signature, expiry, session still alive): the claims can be trusted.
    const auth = await fetcher(`${base}/auth/v1/user`, { headers: asUser });
    if (auth.status === 401 || auth.status === 403) return { ok: false, error: 'signed_out' };
    if (!auth.ok) throw new Unavailable(`auth: ${auth.status}`);
    const user = (await auth.json()) as { id?: unknown };
    const payload = jwtPayload(token);
    const claims = payload ? sessionClaims(payload) : null;
    if (!claims || typeof user.id !== 'string' || claims.userId !== user.id || !UUID.test(claims.userId)) return { ok: false, error: 'signed_out' };
    if (!claims.sessionId || !UUID.test(claims.sessionId)) return { ok: false, error: 'signed_out' };
    const uid = claims.userId;
    const sid = claims.sessionId;

    // 2. Everything the rule needs, at once (reads as the coach: RLS limits them to the coach's own rows).
    const [members, securityRows, vouchRows, sessionOk, cookies] = await Promise.all([
      get<{ workspace_id: string }[]>(`/rest/v1/workspace_members?select=workspace_id&user_id=eq.${uid}&role=in.(owner,staff)&limit=1`),
      get<SecurityRow[]>(`/rest/v1/coach_security?select=${encodeURIComponent(SECURITY_ROW_SELECT.replace(/\s+/g, ''))}&user_id=eq.${uid}`),
      get<{ expires_at: string }[]>(`/rest/v1/coach_secure_sessions?select=expires_at&session_id=eq.${sid}`),
      (async () => {
        const res = await fetcher(`${base}/rest/v1/rpc/coach_session_ok`, {
          method: 'POST',
          headers: { ...asUser, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: '{}',
        });
        if (!res.ok) throw new Unavailable(`coach_session_ok: ${res.status}`);
        return (await res.json()) === true;
      })(),
      readSecurityCookiesWith(cookieSecret, (name) => jar.get(name)),
    ]);
    if (!Array.isArray(members) || members.length === 0) return { ok: false, error: 'not_a_coach' };

    // 3. The website's rule, exactly as requireCoach applies it.
    const facts = buildFacts(claims, securityRows[0] ?? null, cookies, Math.floor(nowMs / 1000));
    const verdict = decide(facts);
    if (verdict.kind !== 'secure') return { ok: false, error: 'not_secure' };

    const existing = { expires_at: vouchRows[0]?.expires_at ?? null, ok: sessionOk };
    if (vouchIsFresh(existing, nowMs)) return { ok: true, expiresAt: existing.expires_at!, wrote: false };

    // 4. Vouch (service key), and forget this coach's rows that have already run out (as vouchForSession does).
    const expiresAt = proofExpiry(facts, verdict.via).toISOString();
    const authAt = new Date((lastAuthAt(claims.amr) ?? 0) * 1000).toISOString();
    const service = serviceHeaders(secretKey);
    const [upsert, cleanup] = await Promise.all([
      fetcher(`${base}/rest/v1/coach_secure_sessions?on_conflict=session_id`, {
        method: 'POST',
        headers: { ...service, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
        // created_at is the database's own clock (its default and the update trigger), never this Worker's.
        body: JSON.stringify({ session_id: sid, user_id: uid, via: verdict.via, auth_at: authAt, expires_at: expiresAt }),
      }),
      fetcher(`${base}/rest/v1/coach_secure_sessions?user_id=eq.${uid}&expires_at=lt.${encodeURIComponent(new Date(nowMs).toISOString())}`, {
        method: 'DELETE',
        headers: { ...service, Prefer: 'return=minimal' },
      }),
    ]);
    if (!upsert.ok) throw new Unavailable(`vouch: ${upsert.status}`);
    if (!cleanup.ok) throw new Unavailable(`cleanup: ${cleanup.status}`);
    return { ok: true, expiresAt, wrote: true };
  } catch (e) {
    // Never the token, a cookie or a key: only which call failed and its status.
    console.warn(`[vouch] refused: ${e instanceof Unavailable ? e.message : 'unexpected error'}`);
    return { ok: false, error: 'unavailable' };
  }
}

/** The /api/vouch response. */
export async function handleVouch(request: Request, config: VouchConfig, fetcher: typeof fetch = fetch, nowMs = Date.now()): Promise<Response> {
  return json(await vouch(request, config, fetcher, nowMs));
}
