// FCM HTTP v1 client for Android devices (Android plan, task B2). Same shape as apns.ts: send(token, payload) answers
// ok | invalid_token (delete the device) | retry | fail. Never throws for an HTTP or auth problem.
//
// Credential: the service-account JSON in the FCM_SERVICE_ACCOUNT_JSON secret (docs/runbooks/environments.md). An
// OAuth2 access token is minted from it (RS256 assertion, google-jwt.ts), cached in push_sender_state with the key id
// that minted it, and re-minted 5 minutes before it expires (Google rate-limits minting; runs are every minute).
import type { ApnsResult } from './apns.ts';
import { GOOGLE_TOKEN_URI, signGoogleJwt } from './google-jwt.ts';

export type FcmConfig = { projectId: string; clientEmail: string; privateKey: string; privateKeyId: string; tokenUri: string };

/** unset: no secret (Android devices are skipped). invalid: set but unusable (Android sends answer retry, reported). */
export type FcmEnv = { kind: 'unset' } | { kind: 'invalid'; reason: string } | { kind: 'ok'; cfg: FcmConfig };

/** What a send answers: an APNs-style result; a retry may carry the server's Retry-After. */
export type PushResult = ApnsResult | { kind: 'retry'; reason: string; retryAfterMs: number };

export type FcmPayload = { title: string; body: string; route: string; type: string; collapseId: string; channelId: string };

export interface FcmTokenStore {
  get(): Promise<{ token: string; expiresAt: Date; keyId: string } | null>;
  put(token: string, expiresAt: Date, keyId: string): Promise<void>;
}

/** Re-mint this long before the cached access token expires. */
export const FCM_REFRESH_MARGIN_MS = 5 * 60 * 1000;
/** One FCM request (or mint) gives up after this long. */
export const FCM_TIMEOUT_MS = 10_000;
/** The small icon (expo-notifications plugin `icon` in app.json → drawable notification_icon) and its tint. */
export const FCM_ICON = 'notification_icon';
export const FCM_COLOR = '#B8734F';

export function fcmConfigFromEnv(get: (k: string) => string | undefined): FcmEnv {
  const raw = get('FCM_SERVICE_ACCOUNT_JSON');
  if (raw === undefined || raw.trim() === '') return { kind: 'unset' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: 'invalid', reason: 'FCM_SERVICE_ACCOUNT_JSON is not JSON' };
  }
  if (typeof parsed !== 'object' || parsed === null) return { kind: 'invalid', reason: 'FCM_SERVICE_ACCOUNT_JSON is not an object' };
  const o = parsed as Record<string, unknown>;
  const str = (k: string) => (typeof o[k] === 'string' && (o[k] as string).length > 0 ? (o[k] as string) : null);
  const missing = ['project_id', 'client_email', 'private_key'].filter((k) => str(k) === null);
  if (missing.length > 0) return { kind: 'invalid', reason: `FCM_SERVICE_ACCOUNT_JSON lacks ${missing.join(', ')}` };
  if (!/-----BEGIN PRIVATE KEY-----/.test(str('private_key')!)) {
    return { kind: 'invalid', reason: 'FCM_SERVICE_ACCOUNT_JSON private_key is not a PKCS#8 PEM key' };
  }
  return {
    kind: 'ok',
    cfg: {
      projectId: str('project_id')!,
      clientEmail: str('client_email')!,
      privateKey: str('private_key')!,
      privateKeyId: str('private_key_id') ?? '',
      tokenUri: str('token_uri') ?? GOOGLE_TOKEN_URI,
    },
  };
}

/** The HTTP v1 message. Data values are strings only (FCM refuses anything else). No badge: Android shows dots. */
export function fcmMessage(token: string, p: FcmPayload): Record<string, unknown> {
  return {
    message: {
      token,
      notification: { title: p.title, body: p.body },
      data: { route: String(p.route), type: String(p.type) },
      android: {
        priority: 'HIGH',
        // A newer notification of the same group replaces the earlier one, like APNs apns-collapse-id.
        collapse_key: p.collapseId,
        notification: {
          channel_id: p.channelId,
          tag: p.collapseId,
          icon: FCM_ICON,
          color: FCM_COLOR,
          sound: 'default',
          // Message text is hidden on a secure lock screen. FCM v1 has no publicVersion field, so Android shows its own
          // generic text there.
          ...(p.type === 'message' ? { visibility: 'PRIVATE' } : {}),
        },
      },
    },
  };
}

type FcmErrorBody = {
  error?: {
    code?: number;
    status?: string;
    message?: string;
    details?: Array<{ '@type'?: string; errorCode?: string; fieldViolations?: Array<{ field?: string }> }>;
  };
};

/** What an FCM answer means. 'auth': our access token was refused (re-mint once, then retry). */
export type FcmVerdict = PushResult | { kind: 'auth'; reason: string };

/** Maps an FCM answer by its error code (details[].errorCode, else error.status), not by HTTP status alone. */
export function mapFcmResponse(status: number, body: unknown, retryAfter: string | null, now: Date): FcmVerdict {
  if (status === 200) return { kind: 'ok' };
  const err = (body as FcmErrorBody | null)?.error ?? {};
  const details = Array.isArray(err.details) ? err.details : [];
  const fcmCode = details.find((d) => typeof d?.errorCode === 'string')?.errorCode;
  const code = fcmCode ?? err.status ?? '';
  const reason = `${code || `HTTP ${status}`}${err.message ? `: ${err.message.slice(0, 200)}` : ''}`;
  const namesToken = details.some((d) => (d?.fieldViolations ?? []).some((v) => v?.field === 'message.token'));

  switch (code) {
    case 'UNREGISTERED':
      return { kind: 'invalid_token', reason };
    case 'INVALID_ARGUMENT':
      // Only a bad token is the device's fault; anything else is our payload, so the token is kept.
      return namesToken ? { kind: 'invalid_token', reason } : { kind: 'fail', reason };
    case 'SENDER_ID_MISMATCH':
      // The token belongs to another Firebase project: permanent for this token, a config mix-up. No delete, no re-mint.
      return { kind: 'fail', reason };
    case 'UNAUTHENTICATED':
    case 'PERMISSION_DENIED':
    case 'THIRD_PARTY_AUTH_ERROR':
      return { kind: 'auth', reason };
    case 'QUOTA_EXCEEDED':
    case 'UNAVAILABLE':
    case 'INTERNAL':
      return retry(reason, retryAfter, now);
  }
  if (status === 401) return { kind: 'auth', reason };
  if (status === 429 || status >= 500) return retry(reason, retryAfter, now);
  return { kind: 'fail', reason };
}

function retry(reason: string, retryAfter: string | null, now: Date): PushResult {
  const ms = retryAfterMs(retryAfter, now);
  return ms === null ? { kind: 'retry', reason } : { kind: 'retry', reason, retryAfterMs: ms };
}

/** Retry-After in seconds or as an HTTP date; null when absent or unreadable. */
export function retryAfterMs(value: string | null, now: Date): number | null {
  if (!value) return null;
  if (/^\d+$/.test(value.trim())) return Number(value.trim()) * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - now.getTime());
}

export interface FcmClient {
  send(token: string, p: FcmPayload): Promise<PushResult>;
  /** Why the access token could not be minted in this run (every send then answered retry), or null. */
  authError(): string | null;
}

export function createFcmClient(
  deps: { cfg: FcmConfig; store: FcmTokenStore; fetch: typeof fetch; now: () => Date; timeoutMs?: number },
): FcmClient {
  const { cfg, store } = deps;
  const timeout = () => AbortSignal.timeout(deps.timeoutMs ?? FCM_TIMEOUT_MS);
  let mintFailure: string | null = null;

  async function mint(): Promise<string> {
    const at = deps.now();
    try {
      const assertion = await signGoogleJwt(cfg, Math.floor(at.getTime() / 1000));
      const res = await deps.fetch(cfg.tokenUri, {
        method: 'POST',
        signal: timeout(),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
      });
      let body: { access_token?: unknown; expires_in?: unknown; error?: unknown } = {};
      try {
        body = (await res.json()) as typeof body;
      } catch { /* reported below */ }
      if (res.status !== 200 || typeof body.access_token !== 'string') {
        throw new Error(`HTTP ${res.status}${typeof body.error === 'string' ? ` ${body.error}` : ''}`);
      }
      const lifeS = typeof body.expires_in === 'number' && body.expires_in > 0 ? body.expires_in : 3600;
      const expiresAt = new Date(at.getTime() + lifeS * 1000);
      await store.put(body.access_token, expiresAt, cfg.privateKeyId);
      return body.access_token;
    } catch (e) {
      mintFailure = `FCM access token could not be minted: ${e instanceof Error ? e.message : String(e)}`;
      throw new Error(mintFailure);
    }
  }

  async function load(): Promise<string> {
    const stored = await store.get();
    if (
      stored && stored.keyId === cfg.privateKeyId &&
      stored.expiresAt.getTime() - deps.now().getTime() > FCM_REFRESH_MARGIN_MS
    ) {
      return stored.token;
    }
    return mint();
  }

  // One access token per run, read or minted once and shared by every send; a failed mint is not retried this run.
  let tokenPromise: Promise<string> | null = null;
  const current = () => (tokenPromise ??= load());

  // Google refused a token: mint a new one, once per refused token, however many sends saw the refusal.
  const reminted = new Map<string, Promise<string>>();
  function remint(refused: string): Promise<string> {
    let next = reminted.get(refused);
    if (!next) {
      next = mint();
      reminted.set(refused, next);
      tokenPromise = next;
    }
    return next;
  }

  async function post(deviceToken: string, p: FcmPayload, access: string): Promise<FcmVerdict> {
    try {
      const res = await deps.fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}/messages:send`, {
        method: 'POST',
        signal: timeout(),
        headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
        body: JSON.stringify(fcmMessage(deviceToken, p)),
      });
      let body: unknown = null;
      if (res.status !== 200) {
        try {
          body = await res.json();
        } catch { /* body is optional */ }
      }
      return mapFcmResponse(res.status, body, res.headers.get('retry-after'), deps.now());
    } catch (e) {
      return { kind: 'retry', reason: `fetch failed: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  return {
    authError: () => mintFailure,
    async send(deviceToken, p) {
      let access: string;
      try {
        access = await current();
      } catch (e) {
        return { kind: 'retry', reason: e instanceof Error ? e.message : String(e) };
      }
      let r = await post(deviceToken, p, access);
      if (r.kind === 'auth') {
        try {
          r = await post(deviceToken, p, await remint(access));
        } catch (e) {
          return { kind: 'retry', reason: e instanceof Error ? e.message : String(e) };
        }
      }
      // Refused again after a fresh token: try later; never delete the device for an auth problem.
      return r.kind === 'auth' ? { kind: 'retry', reason: r.reason } : r;
    },
  };
}
