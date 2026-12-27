import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { prefsFromRow, pushChannelFor, type PushPrefsRow, type ServerPushType } from '@caltracker/shared';
import { apnsConfigFromEnv, createApnsClient, type ApnsConfig, type JwtStore } from './apns.ts';
import { createFcmClient, fcmConfigFromEnv, type FcmEnv, type FcmTokenStore, type PushResult } from './fcm.ts';
import {
  PUSH_MAX_ATTEMPTS,
  planBatch,
  planReminders,
  retryDelayMs,
  type FinishResult,
  type PlannedSend,
  type ReminderCandidate,
  type SenderRow,
  type UserContext,
} from './plan.ts';
import { loadMessagePreviews, planWithPreviews } from './message-preview.ts';
import { withErrorReporting } from '../_shared/report-error.ts';
import { secretKey } from '../_shared/keys.ts';

// send-push (docs/superpowers/specs/2026-11-09-client-push-notifications-design.md): sends client push notifications
// straight to APNs (iPhones) and FCM HTTP v1 (Android phones, fcm.ts). Called only by pg_cron through public.push_dispatch with the x-push-secret header:
//   { job: 'send' }      every minute: claim due push_outbox rows, apply preferences / quiet hours / grouping
//                        (planBatch, pure), send to every device, report back with finish_push_batch.
//   { job: 'reminders' } every 15 minutes: enqueue the daily workout reminder for clients whose time has come.
//   { job: 'group-photo-prune' } nightly: delete group chat photo files older than 90 days through the Storage API
//                        (their messages were already marked expired by private.group_photo_expire).
// verify_jwt is off (supabase/config.toml): the cron job has no user JWT; the shared secret is checked here.
// APNs secrets: APNS_KEY_P8, APNS_KEY_ID, APNS_TEAM_ID, APNS_TOPIC, APNS_ENV (sandbox | production; TestFlight and
// App Store builds use production, a local Debug build gets sandbox tokens). See docs/runbooks/environments.md.
// FCM secret: FCM_SERVICE_ACCOUNT_JSON (a service-account key). Each platform's transport stands alone:
//   unset   -> FCM: Android devices are skipped (a user with only those ends no_device). APNs: each iPhone answers retry,
//              so its rows wait and back off as before Android push; the other platform still sends.
//   invalid -> (set but unusable) or a failed access-token mint: that platform's devices answer retry, so rows back off
//              and end failed after PUSH_MAX_ATTEMPTS, and the run answers 502 so withErrorReporting reports it.
// 503 only when neither transport is configured.

export interface HandlerDeps {
  /** Service-role client. Lives only in this Edge Function, never in app code. */
  supabaseAdmin: SupabaseClient;
  /** The shared secret the cron job sends. Empty: every call is refused. */
  cronSecret: string;
  /** Null when the APNs secrets are not set: iPhones are skipped ('send' answers 503 when FCM is unset too). */
  apns: ApnsConfig | null;
  /** FCM_SERVICE_ACCOUNT_JSON, read with fcmConfigFromEnv. Default: unset (Android devices are skipped). */
  fcm?: FcmEnv;
  /** Used for the APNs and FCM requests. Tests inject a mock; nothing here ever reaches Apple in tests. */
  fetch?: typeof fetch;
  now?: () => Date;
  /** Stop starting new sends after this long (the claim lasts 2 minutes, a request at most 10 s). */
  budgetMs?: number;
  /** Notification groups sent at once. */
  concurrency?: number;
  /** Groups per finish_push_batch call. */
  finishChunk?: number;
}

type OutboxRow = {
  id: string;
  user_id: string;
  type: ServerPushType | 'test';
  group_key: string;
  data: unknown;
  created_at: string;
  attempts: number;
};
type ContextRow = {
  user_id: string;
  prefs: PushPrefsRow | null;
  time_zone: string;
  badge: number;
  tokens: string[];
  builds?: (number | null)[];
  android_tokens?: string[];
  android_builds?: (number | null)[];
};

/** Groups sent at once (each to all of its user's devices at once). */
const GROUP_CONCURRENCY = 8;
/** A run stops starting new sends after this long: well inside the 2-minute claim, so no row is sent twice. */
const SEND_BUDGET_MS = 60_000;
const FINISH_CHUNK = 25;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fail = (error: string, status: number) => json({ error }, status);

function logFailure(step: string, err: unknown) {
  console.error(`send-push: ${step} failed`, err instanceof Error ? err.message : JSON.stringify(err));
}

/** Compares in time independent of where the strings differ. */
function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i % x.length] ?? 0) ^ (y[i % y.length] ?? 0);
  return diff === 0;
}

/** APNs collapse id (max 64 bytes): the first 32 hex chars of SHA-256 of the group key. */
async function collapseId(groupKey: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(groupKey)));
  return Array.from(digest.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The APNs provider token cached in push_sender_state (Apple throttles re-signing). */
function senderStateStore(admin: SupabaseClient): JwtStore {
  return {
    async get() {
      const { data, error } = await admin
        .from('push_sender_state')
        .select('apns_jwt, apns_jwt_issued_at, apns_key_id')
        .eq('id', 1)
        .maybeSingle();
      if (error) logFailure('read jwt', error);
      if (!data?.apns_jwt || !data.apns_jwt_issued_at || !data.apns_key_id) return null;
      return {
        jwt: data.apns_jwt as string,
        issuedAt: new Date(data.apns_jwt_issued_at as string),
        keyId: data.apns_key_id as string,
      };
    },
    async put(jwt, issuedAt, keyId) {
      const { error } = await admin
        .from('push_sender_state')
        .upsert({ id: 1, apns_jwt: jwt, apns_jwt_issued_at: issuedAt.toISOString(), apns_key_id: keyId });
      if (error) logFailure('store jwt', error);
    },
  };
}

/** The FCM access token cached in push_sender_state (Google rate-limits minting). */
function fcmTokenStore(admin: SupabaseClient): FcmTokenStore {
  return {
    async get() {
      const { data, error } = await admin
        .from('push_sender_state')
        .select('fcm_access_token, fcm_token_expires_at, fcm_key_id')
        .eq('id', 1)
        .maybeSingle();
      if (error) logFailure('read fcm token', error);
      if (!data?.fcm_access_token || !data.fcm_token_expires_at) return null;
      return {
        token: data.fcm_access_token as string,
        expiresAt: new Date(data.fcm_token_expires_at as string),
        keyId: (data.fcm_key_id as string | null) ?? '',
      };
    },
    async put(token, expiresAt, keyId) {
      const { error } = await admin
        .from('push_sender_state')
        .upsert({ id: 1, fcm_access_token: token, fcm_token_expires_at: expiresAt.toISOString(), fcm_key_id: keyId });
      if (error) logFailure('store fcm token', error);
    },
  };
}

async function pool<T>(items: readonly T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

/** One group's outcome from its devices' answers. */
function groupOutcome(send: PlannedSend, answers: PushResult[], now: Date): Omit<FinishResult, 'id'> {
  const { title, body } = send.payload;
  // A message's text is never stored in push_outbox: the generic body would be a lie, so none is kept.
  if (answers.some((a) => a.kind === 'ok')) {
    return send.payload.type === 'message' ? { outcome: 'sent', title } : { outcome: 'sent', title, body };
  }
  if (answers.every((a) => a.kind === 'invalid_token')) return { outcome: 'no_device' };
  const reasons = [...new Set(answers.filter((a) => a.kind !== 'ok').map((a) => ('reason' in a ? a.reason : '')))];
  const error = reasons.join('; ');
  const attempt = send.attempts + 1;
  if (answers.some((a) => a.kind === 'retry') && attempt < PUSH_MAX_ATTEMPTS) {
    // FCM may ask for a longer wait (Retry-After); never sooner than the usual back-off.
    const asked = Math.max(0, ...answers.map((a) => ('retryAfterMs' in a ? a.retryAfterMs : 0)));
    const wait = Math.max(retryDelayMs(attempt), asked);
    return { outcome: 'retry', not_before: new Date(now.getTime() + wait).toISOString(), error };
  }
  return { outcome: 'failed', error };
}

export function createHandler({
  supabaseAdmin: admin,
  cronSecret,
  apns,
  fcm = { kind: 'unset' },
  fetch: fetchFn = fetch,
  now = () => new Date(),
  budgetMs = SEND_BUDGET_MS,
  concurrency = GROUP_CONCURRENCY,
  finishChunk = FINISH_CHUNK,
}: HandlerDeps) {
  async function sendJob(cfg: ApnsConfig | null): Promise<Response> {
    const claimed = await admin.rpc('claim_push_batch', { p_limit: 500 });
    if (claimed.error) {
      logFailure('claim', claimed.error);
      return fail('claim failed', 500);
    }
    const rows: SenderRow[] = ((claimed.data ?? []) as OutboxRow[]).map((r) => ({
      id: r.id,
      userId: r.user_id,
      type: r.type,
      groupKey: r.group_key,
      data: r.data,
      createdAt: r.created_at,
      attempts: r.attempts,
    }));
    if (rows.length === 0) return json({ sent: 0, deferred: 0, skipped: 0, failed: 0, retried: 0 });

    const context = await admin.rpc('push_user_context', { p_user_ids: [...new Set(rows.map((r) => r.userId))] });
    if (context.error) {
      // The claims lapse after 2 minutes and the next run tries again.
      logFailure('context', context.error);
      return fail('context failed', 500);
    }
    const ctx = new Map<string, UserContext>(
      ((context.data ?? []) as ContextRow[]).map((c) => [
        c.user_id,
        {
          prefs: prefsFromRow(c.prefs),
          timeZone: c.time_zone,
          badge: c.badge,
          tokens: c.tokens ?? [],
          builds: c.builds ?? [],
          androidTokens: c.android_tokens ?? [],
          androidBuilds: c.android_builds ?? [],
        },
      ]),
    );

    const at = now();
    const { results: planned, sends } = await planWithPreviews(rows, ctx, at, (wanted) => loadMessagePreviews(admin, wanted, logFailure));
    const apnsClient = cfg ? createApnsClient({ cfg, store: senderStateStore(admin), fetch: fetchFn, now }) : null;
    const fcmClient = fcm.kind === 'ok' ? createFcmClient({ cfg: fcm.cfg, store: fcmTokenStore(admin), fetch: fetchFn, now }) : null;
    const all: FinishResult[] = [];
    const skipped = { ios: 0, android: 0 };
    let androidSends = 0;

    /** Records outcomes as soon as they are known, so a run that dies later never sends these rows again. */
    async function finish(results: FinishResult[], deadTokens: string[]): Promise<boolean> {
      if (results.length === 0 && deadTokens.length === 0) return true;
      const finished = await admin.rpc('finish_push_batch', { p_results: results, p_dead_tokens: deadTokens });
      if (finished.error) {
        logFailure('finish', finished.error);
        return false;
      }
      all.push(...results);
      return true;
    }

    if (!(await finish(planned, []))) return fail('finish failed', 500);

    const started = now().getTime();
    const outOfTime = () => now().getTime() - started >= budgetMs;
    for (let i = 0; i < sends.length; i += finishChunk) {
      const chunk = sends.slice(i, i + finishChunk);
      const results: FinishResult[] = [];
      const deadTokens: string[] = [];
      await pool(chunk, concurrency, async (send) => {
        if (outOfTime()) {
          // Out of time: release the rows, due at once, for the next run (not counted as a failed try).
          for (const id of send.ids) results.push({ id, outcome: 'defer', not_before: now().toISOString() });
          return;
        }
        const payload = { ...send.payload, collapseId: await collapseId(send.groupKey) };
        const guard = async (fn: () => Promise<PushResult>): Promise<PushResult> => {
          try {
            return await fn();
          } catch (e) {
            return { kind: 'retry', reason: `send failed: ${e instanceof Error ? e.message : String(e)}` };
          }
        };
        // iPhones: APNs. Without its secrets each iPhone answers retry (the row waits, as before FCM), never no_device.
        const iosTokens = apnsClient ? send.tokens : [];
        skipped.ios += send.tokens.length - iosTokens.length;
        const iosUnset: PushResult[] = apnsClient
          ? []
          : send.tokens.map(() => ({ kind: 'retry', reason: 'APNs secrets are not set' }));
        // Android: FCM; unset skips the devices, invalid answers retry for each (never dropped silently).
        const androidAll = send.androidTokens ?? [];
        const androidTokens = fcm.kind === 'unset' ? [] : androidAll;
        skipped.android += androidAll.length - androidTokens.length;
        if (androidTokens.length > 0) androidSends++;
        const fcmPayload = { ...payload, channelId: pushChannelFor(send.payload.type) };
        const [iosAnswers, androidAnswers] = await Promise.all([
          Promise.all(iosTokens.map((token) => guard(() => apnsClient!.send(token, payload)))),
          Promise.all(
            androidTokens.map((token) =>
              fcm.kind === 'invalid'
                ? Promise.resolve<PushResult>({ kind: 'retry', reason: fcm.reason })
                : guard(() => fcmClient!.send(token, fcmPayload))
            ),
          ),
        ]);
        iosAnswers.forEach((a, j) => {
          if (a.kind !== 'invalid_token') return;
          deadTokens.push(iosTokens[j]!);
          // A Debug build's token is a sandbox token: a production sender gets BadDeviceToken for it.
          console.warn(
            `send-push: APNs (${cfg?.env}) rejected device token ${iosTokens[j]!.slice(0, 8)}…: ${a.reason}; removing it`,
          );
        });
        androidAnswers.forEach((a, j) => {
          if (a.kind !== 'invalid_token') return;
          deadTokens.push(androidTokens[j]!);
          console.warn(`send-push: FCM rejected device token ${androidTokens[j]!.slice(0, 8)}…: ${a.reason}; removing it`);
        });
        const outcome = groupOutcome(send, [...iosAnswers, ...iosUnset, ...androidAnswers], at);
        if (outcome.outcome === 'failed' || outcome.outcome === 'retry') {
          console.warn(`send-push: ${send.payload.type} ${outcome.outcome}: ${outcome.error}`);
        }
        for (const id of send.ids) results.push({ id, ...outcome });
      });
      // The rows of later chunks stay claimed and are sent again by a later run once the claim lapses.
      if (!(await finish(results, deadTokens))) return fail('finish failed', 500);
    }

    if (skipped.ios > 0) console.warn(`send-push: APNs secrets are not set; ${skipped.ios} iPhone device(s) will retry`);
    if (skipped.android > 0) {
      console.warn(`send-push: FCM_SERVICE_ACCOUNT_JSON is not set; skipped ${skipped.android} Android device(s)`);
    }
    const count = (...outcomes: FinishResult['outcome'][]) => all.filter((r) => outcomes.includes(r.outcome)).length;
    const summary = {
      sent: count('sent'),
      deferred: count('defer'),
      skipped: count('disabled', 'no_device', 'expired'),
      failed: count('failed'),
      retried: count('retry'),
    };
    // A broken FCM credential must not drop Android pushes silently: the rows retry, and the run is reported once.
    const fcmProblem = androidSends === 0 ? null : fcm.kind === 'invalid' ? fcm.reason : fcmClient?.authError() ?? null;
    if (fcmProblem) {
      console.error(`send-push: FCM transport failed: ${fcmProblem}`);
      return json({ ...summary, error: 'FCM transport failed' }, 502);
    }
    return json(summary);
  }

  async function remindersJob(): Promise<Response> {
    const { data, error } = await admin.rpc('push_reminder_candidates');
    if (error) {
      logFailure('reminder candidates', error);
      return fail('candidates failed', 500);
    }
    let enqueued = 0;
    for (const row of planReminders((data ?? []) as ReminderCandidate[], now())) {
      const ins = await admin.from('push_outbox').insert(row);
      if (!ins.error) enqueued++;
      else if (ins.error.code !== '23505') logFailure('enqueue reminder', ins.error); // 23505: already queued today
    }
    return json({ enqueued });
  }

  /**
   * Group chat files to delete, listed by the database (service role only) and removed in pages of 100: photos older
   * than 90 days (bucket group-chat-images) icons that are no group's current icon (bucket group-chat-icons)
   * and recipe photos no recipe uses, after a day (bucket recipe-photos), and photos of deleted private messages
   * (bucket message-images). The last one is asked for hourly too (private.message_photo_prune_hourly).
   */
  async function groupPhotoPruneJob(): Promise<Response> {
    let removed = 0;
    const sources = [
      { rpc: 'group_photo_files_to_prune', bucket: 'group-chat-images' },
      { rpc: 'group_icon_files_to_prune', bucket: 'group-chat-icons' },
      { rpc: 'recipe_photo_files_to_prune', bucket: 'recipe-photos' },
      { rpc: 'message_photo_files_to_prune', bucket: 'message-images' },
    ];
    for (const src of sources) {
      for (let page = 0; page < 50; page++) {
        const { data, error } = await admin.rpc(src.rpc, { p_limit: 100 });
        if (error) {
          logFailure('group photo prune list', error);
          return fail('prune failed', 500);
        }
        const names = ((data ?? []) as unknown[]).filter((n): n is string => typeof n === 'string');
        if (names.length === 0) break;
        const del = await admin.storage.from(src.bucket).remove(names);
        if (del.error) {
          logFailure('group photo prune remove', del.error);
          return fail('prune failed', 500);
        }
        removed += names.length;
        if (names.length < 100) break;
      }
    }
    return json({ removed });
  }

  async function handle(req: Request): Promise<Response> {
    if (req.method !== 'POST') return fail('Method not allowed', 405);
    const secret = req.headers.get('x-push-secret');
    if (!cronSecret || secret === null || !sameSecret(secret, cronSecret)) return fail('Unauthorized', 401);
    let job: unknown;
    try {
      job = ((await req.json()) as { job?: unknown } | null)?.job;
    } catch {
      return fail("Send { job: 'send' | 'reminders' | 'group-photo-prune' }.", 400);
    }
    if (job === 'reminders') return remindersJob();
    if (job === 'group-photo-prune') return groupPhotoPruneJob();
    if (job !== 'send') return fail("Send { job: 'send' | 'reminders' | 'group-photo-prune' }.", 400);
    if (!apns && fcm.kind === 'unset') {
      console.error('send-push: neither APNs nor FCM secrets are set (docs/runbooks/environments.md); nothing sent');
      return fail('APNs is not configured', 503);
    }
    return sendJob(apns);
  }

  return async (req: Request): Promise<Response> => {
    try {
      return await handle(req);
    } catch (err) {
      logFailure('request', err);
      return fail('Something went wrong.', 500);
    }
  };
}

if (import.meta.main) {
  const env = Deno.env;
  Deno.serve(
    withErrorReporting(
      'fn:send-push',
      createHandler({
        supabaseAdmin: createClient(env.get('SUPABASE_URL')!, secretKey(env), {
          auth: { persistSession: false, autoRefreshToken: false },
        }),
        cronSecret: env.get('SEND_PUSH_SECRET') ?? '',
        apns: apnsConfigFromEnv((k) => env.get(k)),
        fcm: fcmConfigFromEnv((k) => env.get(k)),
      }),
      { ignoreStatus: [503] },
    ),
  );
}
