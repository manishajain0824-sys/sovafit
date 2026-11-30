import { ErrorRateLimiter } from './caltracker/analytics/client-error.ts';
import { errorSummary } from './caltracker/analytics/error-summary.ts';
import { buildServerErrorEvent } from './caltracker/analytics/server-error.ts';
import { applyUsageSharing, fetchUsageSharing } from './caltracker/analytics/usage-sharing.ts';
import { publishableKey } from './keys.ts';

/**
 * Reports Edge Function failures to PostHog as `$exception` (code `server_error`, `where: fn:<name>`), without
 * delaying the response: the send is handed to `EdgeRuntime.waitUntil` when there is one.
 * Privacy: only builder fields leave (no message, stack, request body or headers). The user id comes from the
 * bearer JWT's `sub`, decoded but NOT verified: attribution only, it grants nothing. No key = no-op.
 * Usage statistics switch (public.privacy_prefs): for a signed-in caller the switch is read first, with their own
 * token (RLS); off = nothing is sent, unreadable = sent without their id or session.
 */

type Env = { get(key: string): string | undefined };
type Deps = {
  env?: Env;
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  waitUntil?: ((p: Promise<unknown>) => void) | undefined;
  /** Statuses that are expected answers, not failures (e.g. send-push's 503 "not configured"). */
  ignoreStatus?: number[];
  /** Never attach the caller's user id (delete-account: no PostHog person may be recreated after erasure). */
  anonymous?: boolean;
};

const DEFAULT_HOST = 'https://us.i.posthog.com';

function runtimeWaitUntil(): ((p: Promise<unknown>) => void) | undefined {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  return typeof runtime?.waitUntil === 'function' ? (p) => runtime.waitUntil!(p) : undefined;
}

function base64UrlDecode(value: string): string {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return new TextDecoder().decode(
    Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0)),
  );
}

function bearerToken(header: string | null): string | null {
  return header?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
}

function userIdFromToken(token: string | null): string | null {
  try {
    if (!token) return null;
    const sub: unknown = (JSON.parse(base64UrlDecode(token.split('.')[1] ?? '')) as { sub?: unknown }).sub;
    return typeof sub === 'string' ? sub : null;
  } catch {
    return null;
  }
}

function safePublishableKey(env: Env): string | undefined {
  try {
    return publishableKey(env);
  } catch {
    return undefined;
  }
}

async function send(body: unknown, key: string, host: string, fetchImpl: NonNullable<Deps['fetch']>): Promise<void> {
  try {
    await fetchImpl(`${host.replace(/\/+$/, '')}/i/v0/e/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // Best effort: reporting never affects the response.
  }
}

function report(
  req: Request,
  where: string,
  error: unknown,
  hasError: boolean,
  deps: Deps,
  mayCount: () => boolean = () => true,
): void {
  try {
    const env = deps.env ?? Deno.env;
    const key = env.get('POSTHOG_SERVER_KEY');
    if (!key) return;
    const token = deps.anonymous ? null : bearerToken(req.headers.get('authorization'));
    const distinctId = userIdFromToken(token);
    const input = {
      ...(hasError ? { error } : {}),
      code: 'server_error',
      where,
      distinctId,
      sessionId: req.headers.get('x-posthog-session-id'),
    };
    const fetchImpl = deps.fetch ?? ((url, init) => fetch(url, init));
    const pending = (async () => {
      const allowed = distinctId
        ? applyUsageSharing(
            input,
            await fetchUsageSharing({
              supabaseUrl: env.get('SUPABASE_URL'),
              apiKey: safePublishableKey(env),
              accessToken: token,
              fetchImpl,
            }),
          )
        : input;
      // Counted only once it may be sent: opted-out callers do not use up the budget.
      if (!allowed || !mayCount()) return;
      const event = buildServerErrorEvent(allowed);
      await send({ api_key: key, ...event }, key, env.get('POSTHOG_HOST') || DEFAULT_HOST, fetchImpl);
    })().catch(() => {});
    const waitUntil = 'waitUntil' in deps ? deps.waitUntil : runtimeWaitUntil();
    if (waitUntil) waitUntil(pending);
    else pending.catch(() => {});
  } catch {
    // Best effort.
  }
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
 * Wraps a `Deno.serve` handler. A thrown error is reported and answered with the same plain 500 Deno.serve gives
 * today; a response with status >= 500 (outside `ignoreStatus`) is reported and returned unchanged.
 * Rate limit (per running copy of the function): the same failure at most once a minute, 30 a minute in all, so a
 * broken function cannot use up PostHog's free monthly quota. Workers-style logs (console.error) are not limited.
 */
export function withErrorReporting(
  where: string,
  handler: (req: Request) => Promise<Response>,
  deps: Deps = {},
): (req: Request) => Promise<Response> {
  const limiter = new ErrorRateLimiter({ sameEveryMs: 60_000, maxPerWindow: 30, windowMs: 60_000 });
  return async (req) => {
    let res: Response;
    try {
      res = await handler(req);
    } catch (error) {
      // Class and code only: the message can quote request data (Supabase keeps function logs).
      console.error(`${where} failed: ${errorSummary(error)}`);
      report(req, where, error, true, deps, () => limiter.allow(`throw|${errorName(error)}`, Date.now()));
      return new Response('Internal Server Error', { status: 500 });
    }
    if (res.status >= 500 && !deps.ignoreStatus?.includes(res.status)) {
      report(req, where, undefined, false, deps, () => limiter.allow(`status|${res.status}`, Date.now()));
    }
    return res;
  };
}
