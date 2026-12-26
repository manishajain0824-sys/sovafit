import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHandler as createWebhookHandler, supabaseStore } from '../billing-webhook/index.ts';
import { withErrorReporting } from '../_shared/report-error.ts';
import { secretKey } from '../_shared/keys.ts';
import { createRazorpayApi, keyModeProblem, RazorpayNotFound, subscriptionEnded, type SubscriptionAnswer } from '../_shared/razorpay.ts';

// The webhook event retry job (billing plan §1.3 steps 3-5, billing PR 6a). Called every 5 minutes by pg_cron
// (public.billing_retry_dispatch, migration 20261221300000) with the x-billing-secret header (BILLING_RETRY_SECRET).
// The database hands out the due events (public.claim_billing_events_for_retry: unfinished, under 10 attempts, leased
// for 15 minutes) and returns nothing while app_config.billing_enabled is false. Each is processed again by the same
// code the webhook uses (billing_apply does nothing twice per event id); the claim counts the attempt and a failure backs off.
//
// POST {} -> 200 { claimed, failed }   401 bad secret   405 not POST   500 database error

export interface ClaimedEvent {
  razorpay_event_id: string;
  event_type: string;
  payload: unknown;
  received_at: string;
  attempts: number;
}

export interface OpenCancelRequest {
  id: string;
  workspace_id: string;
  razorpay_subscription_id: string;
}

export interface RetryDeps {
  supabaseAdmin: SupabaseClient;
  /** The shared secret the cron job sends. Empty: every call is refused. */
  cronSecret: string;
  /** Processes one stored event body the way the webhook does; throws on failure. */
  process: (eventId: string, type: string, payload: Record<string, unknown>, createdAt: string | null) => Promise<void>;
  /** Records the failure and when to try next. The attempt itself was already counted when the event was claimed. */
  markFailed: (eventId: string, error: string, retryAt: Date) => Promise<void>;
  now?: () => Date;
  /** The daily reconcile (POST {"task":"reconcile"}). Absent: that task is refused. */
  reconcile?: {
    getSubscription: (id: string) => Promise<{ id: string; status?: string; current_end?: number | null }>;
    /** Stores a synthetic event the way the webhook stores a real one. */
    storeEvent: (e: { id: string; type: string; payload: unknown }) => Promise<'new' | 'processed' | 'unprocessed'>;
    /** An event that changes nothing but needs the admin's eye (flag) is stored as processed with that flag. */
    markIgnored: (eventId: string, flag: string | null, workspaceId?: string) => Promise<void>;
    /** Cancel requests still open some time after the coach asked (their answer was lost). */
    openCancelRequests: () => Promise<OpenCancelRequest[]>;
    /** Closes a request as failed: Razorpay says the subscription is still there. The reason is kept for the admin. */
    cancelFailed: (requestId: string, reason: string) => Promise<void>;
    /** Subscriptions not proven ended that no other check covers (claim_billing_unended). */
    unendedSubscriptions: () => Promise<UnendedSubscription[]>;
    /** Running plans not read for about a week (claim_billing_running): an end whose message got lost. */
    runningSubscriptions?: () => Promise<UnendedSubscription[]>;
    /** Saves what Razorpay answered, for the admin list. It never proves "not found": only billing-check does. */
    saveAnswer?: (subscriptionId: string, answer: SubscriptionAnswer['answer'], status: string | null) => Promise<void>;
  };
}

export type UnendedSubscription = { workspace_id: string; subscription_id: string };

/** What Razorpay says about a subscription we still think is paid, as the webhook event that would have told us. */
const END_EVENT: Record<string, string> = { halted: 'subscription.halted', cancelled: 'subscription.cancelled', completed: 'subscription.completed', expired: 'subscription.cancelled' };

/** Not ended: the cancel did not go through. Any other status proves nothing, so the request stays open. */
const STILL_THERE = new Set(['created', 'authenticated', 'active', 'pending', 'halted', 'paused']);

/** A request younger than this may still be in the hands of billing-cancel. */
const OPEN_REQUEST_AGE_MS = 15 * 60 * 1000;

/** The oldest open cancel requests, or none while billing is off (nothing could be applied). */
export async function openCancelRequests(admin: SupabaseClient, now: Date): Promise<OpenCancelRequest[]> {
  const config = await admin.from('app_config').select('billing_enabled').limit(1);
  if (config.error) throw new Error(config.error.message);
  if (config.data?.[0]?.billing_enabled !== true) return [];
  const { data, error } = await admin
    .from('billing_cancel_requests')
    .select('id, workspace_id, razorpay_subscription_id')
    .eq('status', 'open')
    .lt('requested_at', new Date(now.getTime() - OPEN_REQUEST_AGE_MS).toISOString())
    .order('requested_at', { ascending: true })
    .limit(25);
  if (error) throw new Error(error.message);
  return (data ?? []) as OpenCancelRequest[];
}

/** The body is optional ({} or nothing = the retry pass). */
async function isReconcileTask(req: Request): Promise<boolean> {
  try {
    return obj(await req.json()).task === 'reconcile';
  } catch {
    return false;
  }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** 5 min, 10, 20, ... capped at 6 hours: Razorpay outages last minutes to hours. */
export function backoffMs(attempts: number): number {
  return Math.min(5 * 60 * 1000 * 2 ** Math.max(0, attempts), 6 * 60 * 60 * 1000);
}

/** Compares SHA-256 digests (always 32 bytes) in constant time, so neither the content nor the length leaks. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const da = new Uint8Array(x);
  const db = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < da.length; i++) diff |= da[i]! ^ db[i]!;
  return diff === 0;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const isoFromUnix = (s: unknown): string | null => (typeof s === 'number' && Number.isFinite(s) && s > 0 ? new Date(s * 1000).toISOString() : null);

export function createHandler({ supabaseAdmin: admin, cronSecret, process, markFailed, now = () => new Date(), reconcile }: RetryDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const secret = req.headers.get('x-billing-secret');
    if (!cronSecret || secret === null || !(await sameSecret(secret, cronSecret))) return json({ error: 'Unauthorized' }, 401);

    if (await isReconcileTask(req)) {
      if (!reconcile) return json({ error: 'reconcile not configured' }, 501);
      const { data, error } = await admin.rpc('claim_billing_reconcile', { p_limit: 25 });
      if (error) {
        console.error('billing-reconcile: claim failed', error.message);
        return json({ error: 'reconcile' }, 500);
      }
      const day = now().toISOString().slice(0, 10);
      let applied = 0;
      let flagged = 0;
      let failed = 0;
      // The same path as the real event: it re-fetches the subscription and applies only what the API agrees with.
      const applyEnd = async (id: string, type: string, subscriptionId: string) => {
        const payload = { subscription: { entity: { id: subscriptionId } } };
        const stored = await reconcile.storeEvent({ id, type, payload: { event: type, created_at: Math.floor(now().getTime() / 1000), payload } });
        if (stored === 'processed') return;
        try {
          await process(id, type, payload, now().toISOString());
          applied++;
        } catch (err) {
          failed++;
          await markFailed(id, (err instanceof Error ? err.message : String(err)).slice(0, 200), new Date(now().getTime() + backoffMs(0)));
        }
      };
      for (const w of (data ?? []) as { workspace_id: string; subscription_id: string; status: string; current_period_end: string | null }[]) {
        try {
          const sub = await reconcile.getSubscription(w.subscription_id);
          const type = END_EVENT[sub.status ?? ''];
          if (type) {
            await applyEnd(`reconcile_${w.subscription_id}_${sub.status}_${day}`, type, w.subscription_id);
          } else if (sub.status === 'active' && w.current_period_end && typeof sub.current_end === 'number' && sub.current_end * 1000 > Date.parse(w.current_period_end) + 86_400_000) {
            // Razorpay has charged again but we never heard: the charge event is lost. The admin looks (billing log, flagged).
            const id = `reconcile_${w.subscription_id}_period_behind_${day}`;
            if ((await reconcile.storeEvent({ id, type: 'reconcile.period_behind', payload: {} })) === 'new') {
              await reconcile.markIgnored(id, 'reconcile_period_behind', w.workspace_id);
              flagged++;
            }
          }
        } catch (err) {
          failed++;
          console.error('billing-reconcile: one subscription failed', err instanceof Error ? err.message : String(err));
        }
      }

      // Cancels whose answer was lost. This only reads Razorpay: it never cancels, because the coach was told the plan runs.
      let requests: OpenCancelRequest[] = [];
      try {
        requests = await reconcile.openCancelRequests();
      } catch (err) {
        failed++;
        console.error('billing-reconcile: could not list open cancel requests', err instanceof Error ? err.message : String(err));
      }
      for (const r of requests) {
        try {
          const sub = await reconcile.getSubscription(r.razorpay_subscription_id);
          if (sub.id !== r.razorpay_subscription_id) throw new Error('razorpay answered with another subscription');
          if (subscriptionEnded(sub)) {
            await applyEnd(`reconcile_cancel_${r.id}_${sub.status}_${day}`, END_EVENT[sub.status!]!, r.razorpay_subscription_id);
          } else if (STILL_THERE.has(sub.status ?? '')) {
            await reconcile.cancelFailed(r.id, `still ${sub.status} at Razorpay`);
            applied++;
          } else {
            const id = `reconcile_cancel_${r.id}_unclear`;
            if ((await reconcile.storeEvent({ id, type: 'reconcile.cancel_unclear', payload: {} })) === 'new') {
              await reconcile.markIgnored(id, 'reconcile_cancel_unclear', r.workspace_id);
              flagged++;
            }
          }
        } catch (err) {
          failed++;
          console.error('billing-reconcile: one cancel request failed', err instanceof Error ? err.message : String(err));
        }
      }

      // Ended at Razorpay (by hand, or never approved in time) but never saved: it blocks deleting the workspace. Only reads.
      let unended: UnendedSubscription[] = [];
      try {
        unended = await reconcile.unendedSubscriptions();
      } catch (err) {
        failed++;
        console.error('billing-reconcile: could not list subscriptions not proven ended', err instanceof Error ? err.message : String(err));
      }
      try {
        unended = [...unended, ...((await reconcile.runningSubscriptions?.()) ?? [])];
      } catch (err) {
        failed++;
        console.error('billing-reconcile: could not list running plans', err instanceof Error ? err.message : String(err));
      }
      const saveAnswer = async (id: string, answer: SubscriptionAnswer['answer'], status: string | null) => {
        await reconcile.saveAnswer?.(id, answer, status).catch((err) => console.error('billing-reconcile: could not save an answer', err instanceof Error ? err.message : String(err)));
      };
      for (const u of unended) {
        try {
          const sub = await reconcile.getSubscription(u.subscription_id).catch(async (err) => {
            await saveAnswer(u.subscription_id, err instanceof RazorpayNotFound ? 'not_found' : 'unreadable', null);
            throw err;
          });
          if (sub.id !== u.subscription_id) throw new Error('razorpay answered with another subscription');
          await saveAnswer(u.subscription_id, subscriptionEnded(sub) ? 'ended' : STILL_THERE.has(sub.status ?? '') ? 'there' : 'unreadable', sub.status ?? null);
          if (subscriptionEnded(sub)) await applyEnd(`reconcile_ended_${u.subscription_id}_${sub.status}_${day}`, END_EVENT[sub.status!]!, u.subscription_id);
        } catch (err) {
          failed++;
          console.error('billing-reconcile: one subscription not proven ended failed', err instanceof Error ? err.message : String(err));
        }
      }
      return json({ checked: (data ?? []).length + requests.length + unended.length, applied, flagged, failed });
    }

    const { data, error } = await admin.rpc('claim_billing_events_for_retry', { p_limit: 20 });
    if (error) {
      console.error('billing-retry: claim failed', error.message);
      return json({ error: 'retry' }, 500);
    }
    const events = (data ?? []) as ClaimedEvent[];
    let failed = 0;
    for (const e of events) {
      // The stored part of the message (storedMessage in billing-webhook): { created_at, payload }.
      const body = obj(e.payload);
      try {
        await process(e.razorpay_event_id, e.event_type, obj(body.payload), isoFromUnix(body.created_at));
      } catch (err) {
        failed++;
        const message = err instanceof Error ? err.message : String(err);
        console.error('billing-retry: processing failed', message);
        try {
          await markFailed(e.razorpay_event_id, message.slice(0, 200), new Date(now().getTime() + backoffMs(e.attempts - 1)));
        } catch (inner) {
          console.error('billing-retry: could not record failure', inner instanceof Error ? inner.message : String(inner));
        }
      }
    }
    return json({ claimed: events.length, failed });
  };
}

if (import.meta.main) {
  const env = Deno.env;
  const admin = createClient(env.get('SUPABASE_URL')!, secretKey(env), { auth: { persistSession: false, autoRefreshToken: false } });
  const keyProblem = keyModeProblem(env);
  const keyId = env.get('RAZORPAY_KEY_ID') ?? '';
  const keySecret = env.get('RAZORPAY_KEY_SECRET') ?? '';
  const store = supabaseStore(admin);
  const api = keyProblem || !keySecret ? null : createRazorpayApi(keyId, keySecret);
  if (!api) console.error('billing-retry: Razorpay keys missing or refused; the daily reconcile will answer 501', keyProblem ?? 'RAZORPAY_KEY_SECRET is missing');
  const webhook = createWebhookHandler({
    store,
    webhookSecret: '',
    api,
    keyProblem: keyProblem ?? (keySecret ? null : 'RAZORPAY_KEY_SECRET is missing'),
  });
  Deno.serve(
    withErrorReporting(
      'fn:billing-retry',
      createHandler({
        supabaseAdmin: admin,
        cronSecret: env.get('BILLING_RETRY_SECRET') ?? '',
        process: webhook.process,
        reconcile: !api ? undefined : { getSubscription: (id) => api!.getSubscription(id), storeEvent: (e) => store.storeEvent(e), markIgnored: async (id, flag, workspaceId) => {
          await store.markIgnored(id, flag);
          if (workspaceId) await admin.from('billing_events').update({ workspace_id: workspaceId }).eq('razorpay_event_id', id);
        }, openCancelRequests: () => openCancelRequests(admin, new Date()), unendedSubscriptions: async () => {
          const { data, error } = await admin.rpc('claim_billing_unended', { p_limit: 25 });
          if (error) throw new Error(`claim_billing_unended: ${error.code ?? ''} ${error.message}`.trim());
          return (data ?? []) as UnendedSubscription[];
        }, runningSubscriptions: async () => {
          const { data, error } = await admin.rpc('claim_billing_running', { p_limit: 25 });
          if (error) throw new Error(`claim_billing_running: ${error.code ?? ''} ${error.message}`.trim());
          return (data ?? []) as UnendedSubscription[];
        }, saveAnswer: async (subscriptionId, answer, status) => {
          const { error } = await admin.rpc('billing_check_save', { p_admin: null, p_subscription_id: subscriptionId, p_answer: answer, p_status: status, p_plan_id: null });
          if (error) throw new Error(`billing_check_save: ${error.code ?? ''}`);
        }, cancelFailed: async (requestId, reason) => {
          const { error } = await admin.rpc('billing_cancel_failed', { p_request: requestId, p_reason: reason });
          if (error) throw new Error(`billing_cancel_failed: ${error.code ?? ''} ${error.message}`.trim());
        } },
        markFailed: async (eventId, message, retryAt) => {
          const { error } = await admin
            .from('billing_events')
            .update({ error: message, next_retry_at: retryAt.toISOString() })
            .eq('razorpay_event_id', eventId)
            .is('processed_at', null);
          if (error) throw new Error(error.message);
        },
      }),
    ),
  );
}
