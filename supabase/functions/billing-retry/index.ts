import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHandler as createWebhookHandler, supabaseStore } from '../billing-webhook/index.ts';
import { withErrorReporting } from '../_shared/report-error.ts';
import { secretKey } from '../_shared/keys.ts';
import { createRazorpayApi, keyModeProblem } from '../_shared/razorpay.ts';

// The webhook event retry job (billing plan §1.3 steps 3-5, billing PR 6a). Called every 5 minutes by pg_cron
// (public.billing_retry_dispatch, migration 20261220500000) with the x-billing-secret header (BILLING_RETRY_SECRET).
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

export interface RetryDeps {
  supabaseAdmin: SupabaseClient;
  /** The shared secret the cron job sends. Empty: every call is refused. */
  cronSecret: string;
  /** Processes one stored event body the way the webhook does; throws on failure. */
  process: (eventId: string, type: string, payload: Record<string, unknown>, createdAt: string | null) => Promise<void>;
  /** Records the failure and when to try next. The attempt itself was already counted when the event was claimed. */
  markFailed: (eventId: string, error: string, retryAt: Date) => Promise<void>;
  now?: () => Date;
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

export function createHandler({ supabaseAdmin: admin, cronSecret, process, markFailed, now = () => new Date() }: RetryDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const secret = req.headers.get('x-billing-secret');
    if (!cronSecret || secret === null || !(await sameSecret(secret, cronSecret))) return json({ error: 'Unauthorized' }, 401);

    const { data, error } = await admin.rpc('claim_billing_events_for_retry', { p_limit: 20 });
    if (error) {
      console.error('billing-retry: claim failed', error.message);
      return json({ error: 'retry' }, 500);
    }
    const events = (data ?? []) as ClaimedEvent[];
    let failed = 0;
    for (const e of events) {
      // The stored payload is the whole webhook body: { event, payload, created_at }.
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
  const webhook = createWebhookHandler({
    store,
    webhookSecret: '',
    api: keyProblem || !keySecret ? null : createRazorpayApi(keyId, keySecret),
    keyProblem: keyProblem ?? (keySecret ? null : 'RAZORPAY_KEY_SECRET is missing'),
  });
  Deno.serve(
    withErrorReporting(
      'fn:billing-retry',
      createHandler({
        supabaseAdmin: admin,
        cronSecret: env.get('BILLING_RETRY_SECRET') ?? '',
        process: webhook.process,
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
