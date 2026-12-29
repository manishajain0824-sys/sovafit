import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { razorpayEventIntent } from '@caltracker/shared';
import { withErrorReporting } from '../_shared/report-error.ts';
import { secretKey } from '../_shared/keys.ts';
import { createRazorpayApi, keyModeProblem, periodPaymentIds, subscriptionEnded, verifyWebhookSignature, type RazorpayApi, type RzpInvoice, type RzpPayment } from '../_shared/razorpay.ts';

// Razorpay webhook (billing plan §1.3). The order of work never changes:
//   1. HMAC-SHA256 of the RAW body bytes against X-Razorpay-Signature (constant time). Bad or missing: 400, nothing stored.
//   2. Store the event by X-Razorpay-Event-Id (insert, on conflict do nothing), only the ids we need (storedMessage).
//      Already stored and finished: 200 and stop.
//      Already stored but never finished (processed_at null): processed now (billing_apply does nothing twice per event id).
//   3. Answer 200 once the event is stored, whatever processing does (Razorpay disables a webhook after repeated non-2xx).
//      A processing failure sets error / attempts / next_retry_at on the stored event for the retry job (billing PR 6).
//   4. Processing maps the event to a workspace ONLY by ids we stored (subscription or payment), never by notes, then
//      re-fetches the subscription / payment from the Razorpay API and decides from that, not from the event body.
//   5. private.billing_apply (through public.billing_apply, service role only) is the only writer of billing state.
// billing_apply refuses while app_config.billing_enabled is off: the event then stays stored for the retry job.

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

export interface StoredWorkspace {
  workspaceId: string;
  /** The subscription the payment belongs to (payment lookups only). */
  subscriptionId: string | null;
}
export interface ApplyResult {
  ok: boolean;
  status?: string;
  reason?: string;
  flag?: string;
}
export interface TierRow {
  amount_minor: number;
  market: 'inr' | 'usd';
}

/** Everything the handler needs from the database, so tests can fake it. */
export interface BillingStore {
  /**
   * 'new' when stored now; otherwise the event id was stored before: 'processed' (done, or ignored on purpose) or
   * 'unprocessed' (stored but never finished: the function died, or a failure was never recorded).
   */
  storeEvent(e: { id: string; type: string; payload: unknown }): Promise<'new' | 'processed' | 'unprocessed'>;
  workspaceForSubscription(subscriptionId: string): Promise<string | null>;
  workspaceForPayment(paymentId: string): Promise<StoredWorkspace | null>;
  tierForPlan(planId: string): Promise<TierRow | null>;
  /** True once billing_apply has saved that this subscription ended. */
  endSaved(subscriptionId: string): Promise<boolean>;
  apply(ws: string, intent: string, facts: Record<string, unknown>, eventId: string): Promise<ApplyResult>;
  /** An event that changes nothing and needs no retry. flag null = nothing to look at (unhandled type, early payment.*). */
  markIgnored(eventId: string, flag: string | null): Promise<void>;
  /** Adds a flag to an already processed event (something the admin must look at), keeping the event processed. */
  flagEvent(eventId: string, flag: string, error: string): Promise<void>;
  /** Processing failed: keep the event, count the attempt, schedule a retry. */
  markFailed(eventId: string, error: string, retryAt: Date): Promise<void>;
}

export interface HandlerDeps {
  store: BillingStore;
  webhookSecret: string;
  /** Null when the key-mode guard refused the configured key: events are still stored, nothing is processed. */
  api: RazorpayApi | null;
  keyProblem: string | null;
  now?: () => Date;
  /** Runs processing after the 200 (EdgeRuntime.waitUntil). Absent: processing finishes before the answer (tests). */
  defer?: (work: Promise<void>) => void;
}

const MAX_BODY = 512 * 1024;
const RETRY_MS = 5 * 60 * 1000;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const isoFromUnix = (s: unknown): string | null => (typeof s === 'number' && Number.isFinite(s) && s > 0 ? new Date(s * 1000).toISOString() : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 100 ? v : null);
// Razorpay ids look like sub_Abc123: only those shapes reach a query.
const rzpId = (v: unknown): string | null => (typeof v === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(v) ? v : null);

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const entity = (payload: Json, key: string): Json => obj(obj(payload[key]).entity);

// Everything `process` reads from a message; all other facts are fetched again from the Razorpay API. Reading one more
// field there means adding it here, or a retry would not see it.
const STORED_IDS: Record<string, string[]> = { subscription: ['id'], payment: ['id'], refund: ['payment_id'], dispute: ['id', 'payment_id'] };

/**
 * The part of a Razorpay message that is stored (billing_events.payload): ids and the event time, picked by name. Card,
 * bank, UPI, email, phone, address and notes never reach the database. The first try works from this too, so a retry
 * from the stored row can't end differently. Ids of another shape are left out: `process` treats them as missing.
 */
export function storedMessage(body: Json): Json {
  const payload: Json = {};
  for (const [key, fields] of Object.entries(STORED_IDS)) {
    const from = entity(obj(body.payload), key);
    const ids = Object.fromEntries(fields.map((f) => [f, rzpId(from[f])]).filter(([, id]) => id !== null));
    if (Object.keys(ids).length > 0) payload[key] = { entity: ids };
  }
  return Number.isFinite(body.created_at) ? { created_at: body.created_at, payload } : { payload };
}

// What a re-fetched subscription status means (billing plan §1.4).
const BY_STATUS: Record<string, string> = {
  authenticated: 'authenticated',
  active: 'charged',
  pending: 'pending',
  halted: 'halted',
  cancelled: 'cancelled',
  completed: 'completed',
  expired: 'cancelled', // never approved in time: it can't be used again
};

function paymentFacts(p: RzpPayment, invoice: RzpInvoice): Json {
  const card = p.card ?? null;
  return {
    id: p.id,
    amount_minor: p.amount,
    currency: p.currency,
    status: p.status,
    method: p.method,
    card_network: card?.network?.toLowerCase(),
    card_last4: card?.last4,
    // Razorpay reports only whether the card is international, not the country: 'XX' marks "abroad, country unknown".
    card_issuer_country: card ? (card.international ? 'XX' : 'IN') : undefined,
    upi_id: p.vpa ?? undefined,
    fee_minor: p.fee ?? undefined,
    paid_at: isoFromUnix(p.created_at),
    // The period this payment bought and when its invoice was paid: what a cancel or a refund is compared with.
    period_start: isoFromUnix(invoice.billing_start),
    period_end: isoFromUnix(invoice.billing_end),
    invoice_paid_at: isoFromUnix(invoice.paid_at),
  };
}

export function createHandler({ store, webhookSecret, api, keyProblem, now = () => new Date(), defer }: HandlerDeps) {
  /** Saves a cancel that Razorpay just confirmed but whose own event has not come yet. True only when it is saved. */
  async function saveEnd(ws: string, subId: string, charge: Json, endedAt: string | null): Promise<boolean> {
    if (await store.endSaved(subId)) return true;
    const id = `cancel_seen_${subId}`;
    const type = 'subscription.cancelled';
    const at = now();
    const stored = await store.storeEvent({ id, type, payload: { event: type, created_at: Math.floor(at.getTime() / 1000), payload: { subscription: { entity: { id: subId } } } } });
    if (stored !== 'processed') {
      await store.apply(ws, 'cancelled', { subscription_id: subId, plan_id: charge.plan_id, period_end: charge.period_end, ended_at: endedAt, event_at: at.toISOString() }, id);
    }
    return store.endSaved(subId);
  }

  /** Processing of one stored event: the retry job (billing PR 6) calls this with the stored row. */
  async function process(eventId: string, type: string, payload: Json, createdAt: string | null): Promise<void> {
    if (!api) throw new Error(`key mode: ${keyProblem ?? 'no Razorpay client'}`);
    const subId = rzpId(entity(payload, 'subscription').id);
    const payId = rzpId(entity(payload, 'payment').id) ?? rzpId(entity(payload, 'refund').payment_id) ?? rzpId(entity(payload, 'dispute').payment_id);
    const isSubscriptionEvent = type.startsWith('subscription.');
    // Types we don't act on (order.paid, ...): processed, nothing to look at.
    if (razorpayEventIntent(type).kind === 'ignore') return store.markIgnored(eventId, null);

    // --- payment-centred events: refunds, disputes, payment.* ---
    if (!isSubscriptionEvent) {
      if (!payId) return store.markIgnored(eventId, 'no_payment_id');
      const owner = await store.workspaceForPayment(payId);
      const acts = type === 'refund.processed' || type === 'payment.dispute.lost';
      // payment.captured / payment.failed usually arrive before subscription.charged records the payment: not an error.
      if (!owner) return store.markIgnored(eventId, acts ? 'unknown_payment' : null);
      let kind = 'ignore';
      if (type === 'refund.processed') {
        const pay = await api.getPayment(payId);
        kind = razorpayEventIntent(type, { refundMinor: pay.amount_refunded, paymentMinor: pay.amount }).kind;
      } else if (type === 'payment.dispute.lost') {
        // The event name alone never lapses a coach: the dispute itself must say lost, for this payment.
        const disputeId = rzpId(entity(payload, 'dispute').id);
        const dispute = disputeId ? await api.getDispute(disputeId) : null;
        if (!dispute || dispute.status !== 'lost' || dispute.payment_id !== payId) return store.markIgnored(eventId, 'dispute_not_lost');
        kind = 'dispute_lost';
      }
      if (kind !== 'refund_full' && kind !== 'dispute_lost') kind = 'ignore';
      const facts: Json = { payment: { id: payId }, event_at: createdAt };
      // Before this can end a plan: does Razorpay know another payment for the same period? A failed read throws, so the
      // event is retried later and nothing changes now.
      if (kind !== 'ignore' && owner.subscriptionId) {
        facts.period_payment_ids = periodPaymentIds(await api.getSubscriptionInvoices(owner.subscriptionId), payId);
      }
      const result = await store.apply(owner.workspaceId, kind, facts, eventId);
      // A refund or lost dispute ended the paid plan: stop Razorpay charging the old subscription (billing plan carry-forward).
      if (result.ok && result.status === 'lapsed' && owner.subscriptionId) {
        try {
          // Already ended: a second cancel is refused, and its error would hide the refund flag. Can't read it: cancel anyway.
          const old = await api.getSubscription(owner.subscriptionId).catch(() => null);
          if (!old || !subscriptionEnded(old)) await api.cancelSubscriptionNow(owner.subscriptionId);
        } catch (err) {
          // The reconcile job (billing PR 6) flags "lapsed here but still charging". Message only: no ids, no body.
          const message = err instanceof Error ? err.message : String(err);
          console.error('billing-webhook: cancel after refund/dispute failed', message);
          await store.flagEvent(eventId, 'cancel_failed', message.slice(0, 200));
        }
      }
      return;
    }

    // --- subscription events ---
    if (!subId) return store.markIgnored(eventId, 'no_subscription_id');
    const ws = await store.workspaceForSubscription(subId);
    if (!ws) return store.markIgnored(eventId, 'unknown_subscription');
    const sub = await api.getSubscription(subId);
    if (sub.id !== subId) return store.markIgnored(eventId, 'subscription_mismatch');
    const current = BY_STATUS[sub.status ?? ''] ?? 'ignore';
    const wanted = razorpayEventIntent(type).kind;
    // Events duplicate and arrive out of order: act only when the API's state agrees with what the event says.
    // Updated / paused / resumed carry no intent of their own and follow the API, except "active" (no new charge to record).
    let intent: string;
    // A captured payment on a subscription of ours is real money: it is always recorded and invoiced, even when the
    // state change is refused (the reason lands in billing_events.flag for the admin).
    let mismatch: string | null = null;
    if (wanted === 'ignore') intent = 'ignore';
    else if (wanted === 'refetch') intent = current === 'charged' ? 'ignore' : current;
    else if (wanted === current) intent = current;
    else if (wanted === 'charged' && rzpId(entity(payload, 'payment').id)) {
      intent = 'charged';
      mismatch = 'refetch_disagrees';
    } else return store.markIgnored(eventId, 'refetch_disagrees');

    const facts: Json = { subscription_id: subId, plan_id: sub.plan_id, period_end: isoFromUnix(sub.current_end), event_at: createdAt };
    if (intent === 'cancelled' || intent === 'completed') facts.ended_at = isoFromUnix(sub.ended_at);
    if (intent === 'charged') {
      const payment = rzpId(entity(payload, 'payment').id);
      if (payment) {
        const pay = await api.getPayment(payment);
        // Refunded before we heard of the charge: still money that came in, so it is recorded, but it starts no plan.
        if (pay.status !== 'captured' && pay.status !== 'refunded') return store.markIgnored(eventId, 'payment_not_captured');
        // The payment must belong to this subscription (through its invoice), not just be named in the event.
        const invoice = pay.invoice_id ? await api.getInvoice(pay.invoice_id) : null;
        if (!invoice || invoice.subscription_id !== subId) return store.markIgnored(eventId, 'payment_not_of_subscription');
        const tier = sub.plan_id ? await store.tierForPlan(sub.plan_id) : null;
        if (tier && (pay.amount !== tier.amount_minor || (pay.currency ?? '').toUpperCase() !== tier.market.toUpperCase())) {
          mismatch = 'amount_mismatch'; // the reason a person must see, whatever else is wrong
        } else if (pay.status === 'refunded') mismatch = 'payment_refunded';
        // Cancelled since this charge: save the cancel first, then billing_apply decides by time whether the charge counts.
        else if (current === 'cancelled' && (await saveEnd(ws, subId, facts, isoFromUnix(sub.ended_at)))) mismatch = null;
        facts.payment = paymentFacts(pay, invoice);
        if (mismatch) facts.mismatch = mismatch;
      }
    }
    const result = await store.apply(ws, intent, facts, eventId);
    // Billing audit M3: a second paid subscription for a workspace that already pays (two tabs, two tiers) keeps charging
    // unless it is cancelled here. A charge on it is already recorded and invoiced; the admin refunds it by hand.
    if (result.reason === 'second_subscription' && (intent === 'authenticated' || intent === 'charged')) {
      const refundDue = intent === 'charged';
      // Already ended at Razorpay (cancelled / completed): nothing to cancel, a charge on it still needs its refund.
      let cancelError: string | null = null;
      if (current !== 'cancelled' && current !== 'completed') {
        try {
          await api.cancelSubscriptionNow(subId);
        } catch (err) {
          cancelError = (err instanceof Error ? err.message : String(err)).slice(0, 200);
          console.error('billing-webhook: cancel of a second subscription failed', cancelError);
        }
      }
      // A failed cancel keeps the refund-due news in the flag; the error text says what failed.
      if (cancelError) await store.flagEvent(eventId, refundDue ? 'second_subscription_cancel_failed_refund_due' : 'second_subscription_cancel_failed', cancelError);
      else await store.flagEvent(eventId, refundDue ? 'second_subscription_refund_due' : 'second_subscription_cancelled', 'second subscription cancelled at Razorpay');
    }
  }

  const handle = async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

    // 1. Signature over the raw bytes.
    const declared = Number(req.headers.get('content-length') ?? '0');
    if (declared > MAX_BODY) return json({ error: 'bad_request' }, 400);
    const raw = new Uint8Array(await req.arrayBuffer());
    if (raw.byteLength === 0 || raw.byteLength > MAX_BODY) return json({ error: 'bad_request' }, 400);
    if (!(await verifyWebhookSignature(raw, req.headers.get('x-razorpay-signature'), webhookSecret))) {
      console.error('billing-webhook: signature check failed');
      return json({ error: 'bad_signature' }, 400);
    }

    let body: Json;
    try {
      body = obj(JSON.parse(new TextDecoder().decode(raw)));
    } catch {
      return json({ error: 'bad_request' }, 400);
    }
    const eventId = str(req.headers.get('x-razorpay-event-id'));
    const type = str(body.event);
    if (!eventId || !type) return json({ error: 'bad_request' }, 400);

    // 2. Store (idempotent). From here on only the stored part is used.
    const message = storedMessage(body);
    let stored: 'new' | 'processed' | 'unprocessed';
    try {
      stored = await store.storeEvent({ id: eventId, type, payload: message });
    } catch (err) {
      // Not stored: let Razorpay retry this one (the only 5xx here).
      console.error('billing-webhook: could not store event', err instanceof Error ? err.message : String(err));
      return json({ error: 'retry' }, 500);
    }
    // A repeat of an event that finished changes nothing. A repeat of one that never finished is the retry: processing it
    // again is safe (billing_apply does nothing twice for the same event id) and without it the event stays stuck forever.
    if (stored === 'processed') return json({ ok: true, duplicate: true });

    // 3-5. Process (after the 200 where the runtime allows); whatever happens the answer is 200 (the event is stored).
    const work = (async () => {
      try {
        await process(eventId, type, obj(message.payload), isoFromUnix(message.created_at));
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        console.error('billing-webhook: processing failed', reason);
        try {
          await store.markFailed(eventId, reason.slice(0, 200), new Date(now().getTime() + RETRY_MS));
        } catch (inner) {
          console.error('billing-webhook: could not record failure', inner instanceof Error ? inner.message : String(inner));
        }
      }
    })();
    if (defer) defer(work);
    else await work;
    return json({ ok: true });
  };
  // The handler is the function itself; `process` is exposed for the retry job (retry query: processed_at is null AND
  // next_retry_at is not null AND next_retry_at <= now()).
  return Object.assign(handle, { process });
}

export function supabaseStore(admin: SupabaseClient): BillingStore {
  return {
    async storeEvent({ id, type, payload }) {
      const { data, error } = await admin
        .from('billing_events')
        .upsert({ razorpay_event_id: id, event_type: type, payload }, { onConflict: 'razorpay_event_id', ignoreDuplicates: true })
        .select('id');
      if (error) throw new Error(error.message);
      if ((data?.length ?? 0) > 0) return 'new';
      const old = await admin.from('billing_events').select('processed_at').eq('razorpay_event_id', id).limit(1);
      if (old.error) throw new Error(old.error.message);
      return old.data?.[0]?.processed_at ? 'processed' : 'unprocessed';
    },
    async workspaceForSubscription(sub) {
      for (const column of ['razorpay_subscription_id', 'replacement_subscription_id']) {
        const own = await admin.from('workspace_billing').select('workspace_id').eq(column, sub).limit(1);
        if (own.error) throw new Error(own.error.message);
        if (own.data?.[0]) return own.data[0].workspace_id as string;
      }
      const attempt = await admin.from('billing_checkout_attempts').select('workspace_id').eq('razorpay_subscription_id', sub).limit(1);
      if (attempt.error) throw new Error(attempt.error.message);
      return (attempt.data?.[0]?.workspace_id as string | undefined) ?? null;
    },
    async workspaceForPayment(pay) {
      const { data, error } = await admin
        .from('billing_payments')
        .select('workspace_id, razorpay_subscription_id')
        .eq('razorpay_payment_id', pay)
        .limit(1);
      if (error) throw new Error(error.message);
      const row = data?.[0];
      if (!row?.workspace_id) return null;
      return { workspaceId: row.workspace_id as string, subscriptionId: (row.razorpay_subscription_id as string | null) ?? null };
    },
    async tierForPlan(plan) {
      const { data, error } = await admin.from('billing_tiers').select('amount_minor, market').eq('razorpay_plan_id', plan).limit(1);
      if (error) throw new Error(error.message);
      return (data?.[0] as TierRow | undefined) ?? null;
    },
    async endSaved(sub) {
      const { data, error } = await admin.from('billing_cancel_requests').select('id').eq('razorpay_subscription_id', sub).eq('status', 'confirmed').limit(1);
      if (error) throw new Error(error.message);
      return (data?.length ?? 0) > 0;
    },
    async apply(ws, intent, facts, eventId) {
      const { data, error } = await admin.rpc('billing_apply', { p_ws: ws, p_intent: intent, p_facts: facts, p_event_id: eventId });
      if (error) throw new Error(`billing_apply: ${error.code ?? ''} ${error.message}`.trim());
      return (data ?? { ok: false }) as ApplyResult;
    },
    async flagEvent(eventId, flag, message) {
      const { error } = await admin.from('billing_events').update({ flag, error: message }).eq('razorpay_event_id', eventId);
      if (error) throw new Error(error.message);
    },
    async markIgnored(eventId, flag) {
      const { error } = await admin
        .from('billing_events')
        .update({ processed_at: new Date().toISOString(), flag, error: null })
        .eq('razorpay_event_id', eventId)
        .is('processed_at', null);
      if (error) throw new Error(error.message);
    },
    async markFailed(eventId, message, retryAt) {
      const cur = await admin.from('billing_events').select('attempts').eq('razorpay_event_id', eventId).limit(1);
      if (cur.error) throw new Error(cur.error.message);
      const attempts = ((cur.data?.[0]?.attempts as number | undefined) ?? 0) + 1;
      const { error } = await admin
        .from('billing_events')
        .update({ error: message, attempts, next_retry_at: retryAt.toISOString() })
        .eq('razorpay_event_id', eventId);
      if (error) throw new Error(error.message);
    },
  };
}

if (import.meta.main) {
  const env = Deno.env;
  const keyProblem = keyModeProblem(env);
  const keyId = env.get('RAZORPAY_KEY_ID') ?? '';
  const keySecret = env.get('RAZORPAY_KEY_SECRET') ?? '';
  const api = keyProblem || !keySecret ? null : createRazorpayApi(keyId, keySecret);
  Deno.serve(
    withErrorReporting(
      'fn:billing-webhook',
      createHandler({
        store: supabaseStore(createClient(env.get('SUPABASE_URL')!, secretKey(env), { auth: { persistSession: false, autoRefreshToken: false } })),
        webhookSecret: env.get('RAZORPAY_WEBHOOK_SECRET') ?? '',
        api,
        keyProblem: keyProblem ?? (keySecret ? null : 'RAZORPAY_KEY_SECRET is missing'),
        defer: (work) => EdgeRuntime.waitUntil(work),
      }),
    ),
  );
}
