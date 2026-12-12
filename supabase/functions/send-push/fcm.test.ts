import { assert, assertEquals } from '@std/assert';
import {
  createFcmClient,
  type FcmConfig,
  fcmConfigFromEnv,
  fcmMessage,
  type FcmPayload,
  type FcmTokenStore,
  mapFcmResponse,
  retryAfterMs,
} from './fcm.ts';
import { FCM_SCOPE, GOOGLE_TOKEN_URI } from './google-jwt.ts';

// Never calls Google: every request goes to an injected fetch.

async function throwawayRsaPem() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  let s = '';
  for (const b of der) s += String.fromCharCode(b);
  return `-----BEGIN PRIVATE KEY-----\n${btoa(s).match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`;
}

const PEM = await throwawayRsaPem();
const CFG: FcmConfig = {
  projectId: 'sovafit-31d87',
  clientEmail: 'send-push-fcm@sovafit-31d87.iam.gserviceaccount.com',
  privateKey: PEM,
  privateKeyId: 'key-1',
  tokenUri: GOOGLE_TOKEN_URI,
};
const T0 = new Date('2026-12-08T10:00:00Z');
const DEVICE = 'dQw4w9WgXcQ:APA91b' + 'x'.repeat(120);
const PAYLOAD: FcmPayload = {
  title: 'Message from Luca',
  body: 'Luca sent you a message.',
  route: '/coach',
  type: 'message',
  collapseId: 'abc123',
  channelId: 'coach',
};
const SEND_URL = 'https://fcm.googleapis.com/v1/projects/sovafit-31d87/messages:send';

const fcmError = (status: string, errorCode?: string, field?: string) => ({
  error: {
    code: 400,
    status,
    message: 'nope',
    details: [
      ...(errorCode ? [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode }] : []),
      ...(field ? [{ '@type': 'type.googleapis.com/google.rpc.BadRequest', fieldViolations: [{ field, description: 'bad' }] }] : []),
    ],
  },
});

type Answer = { status: number; body?: unknown; headers?: Record<string, string> } | Error;
function setup(opts: { send?: Answer[]; mint?: Answer[]; stored?: { token: string; expiresAt: Date; keyId: string } | null; now?: () => Date } = {}) {
  const sends = [...(opts.send ?? [])];
  const mints = [...(opts.mint ?? [])];
  const calls: Array<{ url: string; init: RequestInit }> = [];
  let stored = opts.stored ?? null;
  const puts: Array<{ token: string; expiresAt: Date; keyId: string }> = [];
  const store: FcmTokenStore = {
    get: () => Promise.resolve(stored),
    put: (token, expiresAt, keyId) => {
      stored = { token, expiresAt, keyId };
      puts.push(stored);
      return Promise.resolve();
    },
  };
  let minted = 0;
  const fetchFn = (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init: init ?? {} });
    const isMint = url === GOOGLE_TOKEN_URI;
    const a = isMint
      ? (mints.shift() ?? { status: 200, body: { access_token: `access-${++minted}`, expires_in: 3599, token_type: 'Bearer' } })
      : (sends.shift() ?? { status: 200, body: { name: 'projects/x/messages/1' } });
    if (a instanceof Error) return Promise.reject(a);
    return Promise.resolve(new Response(a.body === undefined ? null : JSON.stringify(a.body), { status: a.status, headers: a.headers }));
  };
  const client = createFcmClient({ cfg: CFG, store, fetch: fetchFn as typeof fetch, now: opts.now ?? (() => T0) });
  const mintCalls = () => calls.filter((c) => c.url === GOOGLE_TOKEN_URI);
  const sendCalls = () => calls.filter((c) => c.url === SEND_URL);
  return { client, calls, puts, mintCalls, sendCalls };
}

// Config ----------------------------------------------------------------------------------------------------------------

Deno.test('config: unset when the secret is absent or blank', () => {
  assertEquals(fcmConfigFromEnv(() => undefined), { kind: 'unset' });
  assertEquals(fcmConfigFromEnv(() => '  '), { kind: 'unset' });
});

Deno.test('config: invalid (not unset) when it does not parse or lacks a field', () => {
  assertEquals(fcmConfigFromEnv(() => '{not json').kind, 'invalid');
  const lacks = fcmConfigFromEnv(() => JSON.stringify({ project_id: 'p', client_email: 'e' }));
  assertEquals(lacks, { kind: 'invalid', reason: 'FCM_SERVICE_ACCOUNT_JSON lacks private_key' });
  assertEquals(fcmConfigFromEnv(() => JSON.stringify({ project_id: 'p', client_email: 'e', private_key: 'x' })).kind, 'invalid');
  assertEquals(fcmConfigFromEnv(() => '"a string"').kind, 'invalid');
});

Deno.test('config: a service-account JSON gives the config (token_uri defaults to Google)', () => {
  const json = JSON.stringify({ type: 'service_account', project_id: 'sovafit-31d87', private_key_id: 'k1', private_key: PEM, client_email: 'a@b' });
  assertEquals(fcmConfigFromEnv((k) => (k === 'FCM_SERVICE_ACCOUNT_JSON' ? json : undefined)), {
    kind: 'ok',
    cfg: { projectId: 'sovafit-31d87', clientEmail: 'a@b', privateKey: PEM, privateKeyId: 'k1', tokenUri: GOOGLE_TOKEN_URI },
  });
});

// Payload ----------------------------------------------------------------------------------------------------------------

Deno.test('message shape: notification + string-only data + android channel, tag and collapse key', () => {
  const m = fcmMessage(DEVICE, PAYLOAD);
  assertEquals(m, {
    message: {
      token: DEVICE,
      notification: { title: 'Message from Luca', body: 'Luca sent you a message.' },
      data: { route: '/coach', type: 'message' },
      android: {
        priority: 'HIGH',
        collapse_key: 'abc123',
        notification: { channel_id: 'coach', tag: 'abc123', icon: 'notification_icon', color: '#B8734F', sound: 'default', visibility: 'PRIVATE' },
      },
    },
  });
  const data = (m.message as { data: Record<string, unknown> }).data;
  assert(Object.values(data).every((v) => typeof v === 'string'), 'FCM data values are strings only');
  assert(!('badge' in JSON.parse(JSON.stringify(m)).message), 'no badge');
});

// Error mapping ------------------------------------------------------------------------------------------------------------

Deno.test('mapping: 200 ok; UNREGISTERED deletes; INVALID_ARGUMENT on message.token deletes', () => {
  assertEquals(mapFcmResponse(200, null, null, T0), { kind: 'ok' });
  assertEquals(mapFcmResponse(404, fcmError('NOT_FOUND', 'UNREGISTERED'), null, T0).kind, 'invalid_token');
  assertEquals(mapFcmResponse(400, fcmError('INVALID_ARGUMENT', 'INVALID_ARGUMENT', 'message.token'), null, T0).kind, 'invalid_token');
});

Deno.test('mapping: INVALID_ARGUMENT on another field is our payload: fail, token kept', () => {
  assertEquals(mapFcmResponse(400, fcmError('INVALID_ARGUMENT', 'INVALID_ARGUMENT', 'message.android.notification.color'), null, T0).kind, 'fail');
  assertEquals(mapFcmResponse(400, fcmError('INVALID_ARGUMENT'), null, T0).kind, 'fail');
});

Deno.test('mapping: SENDER_ID_MISMATCH fails (never delete, never re-mint)', () => {
  assertEquals(mapFcmResponse(403, fcmError('PERMISSION_DENIED', 'SENDER_ID_MISMATCH'), null, T0).kind, 'fail');
});

Deno.test('mapping: quota, unavailable, internal and 5xx retry, with Retry-After', () => {
  assertEquals(mapFcmResponse(429, fcmError('RESOURCE_EXHAUSTED', 'QUOTA_EXCEEDED'), '30', T0), {
    kind: 'retry',
    reason: 'QUOTA_EXCEEDED: nope',
    retryAfterMs: 30_000,
  });
  assertEquals(mapFcmResponse(503, fcmError('UNAVAILABLE', 'UNAVAILABLE'), null, T0).kind, 'retry');
  assertEquals(mapFcmResponse(500, fcmError('INTERNAL', 'INTERNAL'), null, T0).kind, 'retry');
  assertEquals(mapFcmResponse(502, null, null, T0).kind, 'retry');
});

Deno.test('mapping: auth refusals ask for a re-mint; anything else fails', () => {
  assertEquals(mapFcmResponse(401, fcmError('UNAUTHENTICATED'), null, T0).kind, 'auth');
  assertEquals(mapFcmResponse(403, fcmError('PERMISSION_DENIED'), null, T0).kind, 'auth');
  assertEquals(mapFcmResponse(401, fcmError('UNAUTHENTICATED', 'THIRD_PARTY_AUTH_ERROR'), null, T0).kind, 'auth');
  assertEquals(mapFcmResponse(418, null, null, T0).kind, 'fail');
});

Deno.test('retryAfterMs: seconds or an HTTP date', () => {
  assertEquals(retryAfterMs('5', T0), 5000);
  assertEquals(retryAfterMs(new Date(T0.getTime() + 60_000).toUTCString(), T0), 60_000);
  assertEquals(retryAfterMs('soon', T0), null);
  assertEquals(retryAfterMs(null, T0), null);
});

// Client -----------------------------------------------------------------------------------------------------------------

Deno.test('client: mints once (JWT bearer grant), caches it with the key id, and sends with it', async () => {
  const s = setup();
  assertEquals(await s.client.send(DEVICE, PAYLOAD), { kind: 'ok' });
  assertEquals(await s.client.send(DEVICE, PAYLOAD), { kind: 'ok' });
  assertEquals(s.mintCalls().length, 1);
  const form = new URLSearchParams(String(s.mintCalls()[0]!.init.body));
  assertEquals(form.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  const claims = JSON.parse(atob(form.get('assertion')!.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')));
  assertEquals(claims.scope, FCM_SCOPE);
  assertEquals(claims.iss, CFG.clientEmail);
  assertEquals(s.puts, [{ token: 'access-1', expiresAt: new Date(T0.getTime() + 3599_000), keyId: 'key-1' }]);
  const send = s.sendCalls()[0]!;
  assertEquals((send.init.headers as Record<string, string>).authorization, 'Bearer access-1');
  assertEquals(JSON.parse(String(send.init.body)).message.token, DEVICE);
});

Deno.test('client: uses a cached token until 5 minutes before expiry, and not one minted with another key', async () => {
  const fresh = setup({ stored: { token: 'cached', expiresAt: new Date(T0.getTime() + 6 * 60_000), keyId: 'key-1' } });
  await fresh.client.send(DEVICE, PAYLOAD);
  assertEquals(fresh.mintCalls().length, 0);
  assertEquals((fresh.sendCalls()[0]!.init.headers as Record<string, string>).authorization, 'Bearer cached');

  const nearlyExpired = setup({ stored: { token: 'cached', expiresAt: new Date(T0.getTime() + 4 * 60_000), keyId: 'key-1' } });
  await nearlyExpired.client.send(DEVICE, PAYLOAD);
  assertEquals(nearlyExpired.mintCalls().length, 1);

  const rotated = setup({ stored: { token: 'cached', expiresAt: new Date(T0.getTime() + 50 * 60_000), keyId: 'old-key' } });
  await rotated.client.send(DEVICE, PAYLOAD);
  assertEquals(rotated.mintCalls().length, 1);
});

Deno.test('client: a failed mint answers retry for every send in the run, minted once, and is reported', async () => {
  const s = setup({ mint: [{ status: 400, body: { error: 'invalid_grant' } }] });
  const a = await s.client.send(DEVICE, PAYLOAD);
  const b = await s.client.send(DEVICE, PAYLOAD);
  assertEquals(a.kind, 'retry');
  assertEquals(b.kind, 'retry');
  assertEquals(s.mintCalls().length, 1);
  assertEquals(s.sendCalls().length, 0);
  assertEquals(s.client.authError(), 'FCM access token could not be minted: HTTP 400 invalid_grant');
  assertEquals(s.puts.length, 0);
});

Deno.test('client: an auth refusal re-mints once and resends; refused again is retry, never a delete', async () => {
  const ok = setup({ send: [{ status: 401, body: fcmError('UNAUTHENTICATED') }] });
  assertEquals(await ok.client.send(DEVICE, PAYLOAD), { kind: 'ok' });
  assertEquals(ok.mintCalls().length, 2);
  assertEquals((ok.sendCalls()[1]!.init.headers as Record<string, string>).authorization, 'Bearer access-2');

  const again = setup({ send: [{ status: 403, body: fcmError('PERMISSION_DENIED') }, { status: 403, body: fcmError('PERMISSION_DENIED') }] });
  assertEquals((await again.client.send(DEVICE, PAYLOAD)).kind, 'retry');
  assertEquals(again.mintCalls().length, 2);
});

Deno.test('client: SENDER_ID_MISMATCH neither re-mints nor deletes', async () => {
  const s = setup({ send: [{ status: 403, body: fcmError('PERMISSION_DENIED', 'SENDER_ID_MISMATCH') }] });
  assertEquals((await s.client.send(DEVICE, PAYLOAD)).kind, 'fail');
  assertEquals(s.mintCalls().length, 1);
  assertEquals(s.sendCalls().length, 1);
});

Deno.test('client: a network error is retry', async () => {
  const s = setup({ send: [new Error('connection reset')] });
  assertEquals(await s.client.send(DEVICE, PAYLOAD), { kind: 'retry', reason: 'fetch failed: connection reset' });
});

Deno.test('client: an unregistered token is invalid_token', async () => {
  const s = setup({ send: [{ status: 404, body: fcmError('NOT_FOUND', 'UNREGISTERED') }] });
  assertEquals((await s.client.send(DEVICE, PAYLOAD)).kind, 'invalid_token');
});
