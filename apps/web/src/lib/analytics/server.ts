import 'server-only';
import {
  ErrorRateLimiter,
  applyUsageSharing,
  buildServerErrorEvent,
  fetchUsageSharing,
  type ServerErrorEvent,
  type ServerErrorInput,
} from '@caltracker/shared';
import { headers } from 'next/headers';
import { after } from 'next/server';
import { supabasePublicKey } from '@/lib/supabase/keys';

/**
 * Server-side error reporting to PostHog (server actions, request errors). Plain `fetch` to PostHog's capture API
 * and Next's `after()`: nothing host-specific, so it works on Cloudflare (OpenNext) and Vercel alike.
 * Privacy: the event comes only from `buildServerErrorEvent` (fixed fields; never the error's message or stack).
 * No `POSTHOG_SERVER_KEY` = no-op. Nothing here ever throws or delays the user's response.
 * Usage statistics switch (public.privacy_prefs): for a signed-in coach the switch is read first (PostgREST with their
 * own token from the auth cookie, RLS); off = nothing is sent, unreadable = sent without their id or session.
 */

const DEFAULT_HOST = 'https://us.i.posthog.com';
const SESSION_HEADER = 'x-posthog-session-id';

export type SendOptions = { key?: string | undefined; host?: string | undefined; fetchImpl?: typeof fetch };

/** Posts one event to PostHog. Resolves (never rejects) on no key, a bad host, an HTTP error or a timeout. */
export async function send(event: ServerErrorEvent, opts: SendOptions = {}): Promise<void> {
  try {
    const key = opts.key ?? process.env.POSTHOG_SERVER_KEY;
    if (!key) return;
    const host = (opts.host || process.env.POSTHOG_HOST || DEFAULT_HOST).replace(/\/+$/, '');
    const fetchImpl = opts.fetchImpl ?? fetch;
    await fetchImpl(`${host}/i/v0/e/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: key, ...event }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Reporting is best effort: a failed send must never surface to the user.
  }
}

/** Access token and PostHog session id of the current request (from the cookie; no network call). */
async function currentIds(): Promise<{ accessToken: string | null; sessionId: string | null }> {
  try {
    const h = await headers();
    return { accessToken: accessTokenFromCookieHeader(h.get('cookie')), sessionId: h.get(SESSION_HEADER) };
  } catch {
    return { accessToken: null, sessionId: null };
  }
}

function publicKeyOrUndefined(): string | undefined {
  try {
    return supabasePublicKey();
  } catch {
    return undefined;
  }
}

/**
 * The event input as this person's usage switch allows it: null = send nothing. Without a person there is nothing to
 * look up. The lookup is a PostgREST read with the caller's own token (RLS), not a Supabase Auth call.
 */
export async function withUsageSharing(
  input: ServerErrorInput,
  accessToken: string | null,
  fetchImpl?: typeof fetch,
): Promise<ServerErrorInput | null> {
  if (!input.distinctId) return input;
  const sharing = await fetchUsageSharing({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    apiKey: publicKeyOrUndefined(),
    accessToken,
    ...(fetchImpl ? { fetchImpl } : {}),
  });
  return applyUsageSharing(input, sharing);
}

/**
 * Reports a server failure after the response is sent (`after()`), with the signed-in user's id (decoded from the
 * auth cookie: no Supabase Auth call) and the browser's PostHog session id when there is one, unless the coach switched
 * usage statistics off. For server actions and route handlers. Never throws.
 */
export function reportServerError(input: { error?: unknown; code: string; where: string }): void {
  try {
    if (!process.env.POSTHOG_SERVER_KEY) return;
    after(async () => {
      try {
        const { accessToken, sessionId } = await currentIds();
        const allowed = await withUsageSharing({ ...input, distinctId: userIdFromToken(accessToken), sessionId }, accessToken);
        // Counted only once it may be sent: opted-out coaches do not use up the budget.
        if (allowed && limiter.allow(`${input.where}|${input.code}`, Date.now())) await send(buildServerErrorEvent(allowed));
      } catch {
        // Best effort.
      }
    });
  } catch {
    // after() outside a request scope throws: reporting is skipped.
  }
}

type RequestHeaders = Record<string, string | string[] | undefined>;

function header(headersIn: RequestHeaders, name: string): string | null {
  const value = headersIn[name];
  return typeof value === 'string' ? value : Array.isArray(value) ? (value[0] ?? null) : null;
}

function base64UrlDecode(value: string): string {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return new TextDecoder().decode(Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0)));
}

/**
 * The access token from the Supabase auth cookie, NOT verified: used only to read the person's own usage switch
 * (PostgREST checks it) and, decoded, for attribution. Handles chunked (`.0`, `.1` …) and `base64-` cookies.
 * Anything unreadable = null.
 */
export function accessTokenFromCookieHeader(cookieHeader: string | null): string | null {
  try {
    if (!cookieHeader) return null;
    const parts = new Map<string, string>();
    for (const pair of cookieHeader.split(';')) {
      const at = pair.indexOf('=');
      if (at < 0) continue;
      parts.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
    }
    const base = [...parts.keys()].map((n) => n.replace(/\.\d+$/, '')).find((n) => /^sb-[^.]+-auth-token$/.test(n));
    if (!base) return null;
    let raw = parts.get(base);
    if (raw === undefined) {
      const chunks: string[] = [];
      for (let i = 0; parts.has(`${base}.${i}`); i++) chunks.push(parts.get(`${base}.${i}`)!);
      raw = chunks.join('');
    }
    raw = decodeURIComponent(raw);
    const json = raw.startsWith('base64-') ? base64UrlDecode(raw.slice('base64-'.length)) : raw;
    const token: unknown = (JSON.parse(json) as { access_token?: unknown }).access_token;
    return typeof token === 'string' ? token : null;
  } catch {
    return null;
  }
}

/** The user id (`sub`) of an access token, decoded but NOT verified: attribution only, never used to grant anything. */
function userIdFromToken(token: string | null): string | null {
  try {
    if (!token) return null;
    const sub: unknown = (JSON.parse(base64UrlDecode(token.split('.')[1] ?? '')) as { sub?: unknown }).sub;
    return typeof sub === 'string' ? sub : null;
  } catch {
    return null;
  }
}

/** The user id (`sub`) from the Supabase auth cookie (see accessTokenFromCookieHeader). Anything unreadable = null. */
export function userIdFromCookieHeader(cookieHeader: string | null): string | null {
  return userIdFromToken(accessTokenFromCookieHeader(cookieHeader));
}

/** `/(coach)/clients/[clientId]/page` → `clients/[clientId]` (route pattern, never real ids or query text). */
export function scrubRoutePath(routePath: string): string {
  const cleaned = routePath
    .split('?')[0]!
    .split('/')
    .filter((segment) => segment !== '' && !/^\(.*\)$/.test(segment) && !segment.startsWith('@'))
    .join('/')
    .replace(/(^|\/)page$/, '')
    .replace(/[^A-Za-z0-9_./[\]-]/g, '_')
    .slice(0, 80);
  return cleaned === '' ? '/' : cleaned;
}

type RequestContext = { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined };

/** The host's `waitUntil` for this request, through Next's portable request-context symbol (OpenNext and Vercel). */
function requestWaitUntil(): ((p: Promise<unknown>) => void) | undefined {
  try {
    const ctx = (globalThis as unknown as Record<symbol, RequestContext | undefined>)[Symbol.for('@next/request-context')];
    const waitUntil = ctx?.get?.()?.waitUntil;
    return typeof waitUntil === 'function' ? (p) => waitUntil(p) : undefined;
  } catch {
    return undefined;
  }
}

/** Request kinds reported, and the `where` prefix each gets. Middleware/proxy errors are left to Workers Logs. */
const ROUTE_KINDS: Record<string, string> = { action: 'action', render: 'render', route: 'route' };

/**
 * Next's control-flow "errors" (redirect(), notFound(), forbidden(), dynamic-rendering bail-outs) are not failures.
 * Only the digest is read (never the message).
 */
export function isNextControlFlow(error: unknown): boolean {
  try {
    const digest: unknown = error && typeof error === 'object' ? (error as { digest?: unknown }).digest : undefined;
    return typeof digest === 'string' && /^(NEXT_|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING)/.test(digest);
  } catch {
    return false;
  }
}

/**
 * One server instance sends the same failure (same kind, page and error type) at most once a minute, and at most
 * 30 a minute in all: a page that breaks for everyone must not use up PostHog's free monthly quota in an afternoon.
 */
const newLimiter = () => new ErrorRateLimiter({ sameEveryMs: 60_000, maxPerWindow: 30, windowMs: 60_000 });
let limiter = newLimiter();

/** For tests: a fresh limiter. */
export function resetServerErrorLimiter(): void {
  limiter = newLimiter();
}

function errorName(error: unknown): string {
  try {
    const name: unknown = (error as { constructor?: { name?: unknown } } | null)?.constructor?.name;
    return typeof name === 'string' ? name.slice(0, 40) : 'Error';
  } catch {
    return 'Error';
  }
}

/**
 * Next's `onRequestError` for a thrown server action, page render or route handler error, with the user id from the
 * auth cookie and the session id header (unless the coach switched usage statistics off). Next does NOT await this
 * hook, so the send is handed to the request context's `waitUntil` (keeps the Worker alive until it finishes);
 * without one it is awaited here. Never throws.
 */
export async function reportRequestError(
  error: unknown,
  request: { headers: RequestHeaders },
  context: { routeType: string; routePath: string },
  opts: SendOptions = {},
): Promise<void> {
  try {
    const kind = ROUTE_KINDS[context.routeType];
    if (!kind || isNextControlFlow(error)) return;
    const where = `${kind}:${scrubRoutePath(context.routePath)}`;
    const accessToken = accessTokenFromCookieHeader(header(request.headers, 'cookie'));
    const pending = (async () => {
      const allowed = await withUsageSharing(
        {
          error,
          code: 'server_error',
          where,
          distinctId: userIdFromToken(accessToken),
          sessionId: header(request.headers, SESSION_HEADER),
        },
        accessToken,
        opts.fetchImpl,
      );
      if (allowed && limiter.allow(`${where}|${errorName(error)}`, Date.now())) await send(buildServerErrorEvent(allowed), opts);
    })().catch(() => undefined);
    const waitUntil = requestWaitUntil();
    if (waitUntil) waitUntil(pending);
    else await pending;
  } catch {
    // Best effort.
  }
}
