import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createHandler as createWebhookHandler, supabaseStore, type BillingStore } from '../billing-webhook/index.ts';
import { withErrorReporting } from '../_shared/report-error.ts';
import { publishableKey, secretKey } from '../_shared/keys.ts';
import { createRazorpayApi, keyModeProblem, subscriptionEnded, type RazorpayApi, type RzpSubscription } from '../_shared/razorpay.ts';

// Starts a Razorpay subscription for the signed-in coach (billing plan §1.2, §1.7, §4). POST, the coach's JWT.
//   body { workspaceId, tier: 'solo'|'pro'|'studio', interval: 'monthly'|'yearly', consent: { version, amountMinor, currency, firstPaymentAt } }
//        consent: the words the coach ticked, the price in them, and when the first payment is (null: today). Checked against the database before anything is asked of
//        Razorpay, and saved with the checkout (also a reused one) before a subscription is handed out.
//   200 { subscriptionId, keyId }   keyId is Razorpay's public key id, handed to Checkout
//   401 no or bad JWT   403 not the workspace owner / not signed in with two-step
//   409 { error: <reason> }  billing off, USD checkout off, already subscribed, plan not set up, comped, and:
//       old_plan_not_ended       an approved subscription isn't proven ended: the coach must cancel it first
//       old_checkout_not_ended   an earlier try nobody approved couldn't be proven ended: try again later
//       consent_required / consent_changed / consent_not_ready   no tick / not the newest words / no approved words yet
//       price_changed            the coach saw another price
//       first_payment_changed    the coach saw another first payment; with { firstPaymentAt } when it is known: ask again
//       country_not_supported    paid plans can't be bought in the sign-up country
//   502/500 { error: 'retry' }
// Calls are made by the web server (a server action), never from the browser, so there is no CORS preflight (no OPTIONS).
// Never two at once: an earlier try nobody approved is ended at Razorpay, and that is saved, before a new subscription is
// created. Of two calls at the same moment the database records one; the other's subscription is never handed out.
// The browser never sends a price, plan id, currency or start date: the database picks the plan from billing_tiers by
// the workspace's own market (public.billing_checkout_prepare, owner only). Entitlement is granted only by the webhook.

const Body = z.object({
  workspaceId: z.uuid(),
  tier: z.enum(['solo', 'pro', 'studio']),
  interval: z.enum(['monthly', 'yearly']),
  // Missing is answered with its own reason (consent_required), not as a bad request.
  consent: z.object({ version: z.string().min(1).max(64), amountMinor: z.int().positive(), currency: z.string().length(3),
    firstPaymentAt: z.iso.datetime({ offset: true }).nullable() }).optional(),
});

export interface HandlerDeps {
  supabaseAdmin: SupabaseClient;
  createCallerClient: (authHeader: string) => SupabaseClient;
  /** Null when the key-mode guard refused the key. */
  api: RazorpayApi | null;
  keyId: string;
  keyProblem: string | null;
  store: Pick<BillingStore, 'storeEvent' | 'markFailed'>;
  /** The webhook's processing of one stored event: it reads Razorpay again and applies what it says. */
  process: (eventId: string, type: string, payload: Record<string, unknown>, createdAt: string | null) => Promise<void>;
  /** Whether the end of this subscription is saved. */
  savedEnd: (ws: string, subscriptionId: string) => Promise<boolean>;
  /** Saves which Razorpay plan a subscription was made on: later proof that a key asks the right account and mode. */
  savePlan?: (subscriptionId: string, planId: string) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
}

type Prepared = {
  plan_id: string;
  amount_minor: number;
  currency: string;
  market: string;
  start_at: string | null;
  /** The newest approved words: the only ones accepted. */
  consent_version: string | null;
  reuse_subscription_id: string | null;
  /** Not proven ended, and as far as we know never approved. */
  unapproved_subscription_ids?: string[];
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
// The database enum is 'month' | 'year'; the request says monthly / yearly.
const DB_INTERVAL = { monthly: 'month', yearly: 'year' } as const;
const REASONS = new Set(['old_plan_not_ended', 'old_checkout_not_ended', 'consent_not_ready', 'consent_required', 'consent_changed', 'country_not_supported', 'price_changed', 'first_payment_changed', 'checkout_changed', 'too_many_attempts', 'billing_disabled', 'comped', 'usd_checkout_off', 'already_subscribed', 'subscription_pending', 'plan_not_configured']);

/** How long a coach has to approve a new subscription. */
const APPROVE_WITHIN_S = 48 * 60 * 60;
/** Waits before each read after a cancel call. */
const READ_WAITS_MS = [0, 1000];
const RETRY_MS = 5 * 60 * 1000;

/** Razorpay keeps whole seconds; null means at once. */
const seconds = (iso: string | null) => (iso === null ? null : Math.floor(Date.parse(iso) / 1000));

const text = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 200);

export function createHandler(deps: HandlerDeps) {
  const { supabaseAdmin: admin, store, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = deps;

  /** Ends a try nobody approved, and saves that. True only when both are proven: Razorpay reads as ended and our record says so. */
  async function endUnapproved(api: RazorpayApi, ws: string, before: RzpSubscription): Promise<boolean> {
    const id = before.id;
    let ended = subscriptionEnded(before) ? before : null;
    if (!ended) {
      await api.cancelSubscriptionNow(id).catch((err) => console.error('billing-checkout: cancel call failed, reading again', text(err)));
      for (const wait of READ_WAITS_MS) {
        if (wait) await sleep(wait);
        const now = await api.getSubscription(id);
        if (now.id === id && subscriptionEnded(now)) ended = now;
        if (ended) break;
      }
    }
    if (!ended) return false;
    const type = ended.status === 'completed' ? 'subscription.completed' : 'subscription.cancelled';
    const eventId = `checkout_end_${id}`;
    const at = Math.floor(Date.now() / 1000);
    const entities = { subscription: { entity: { id } } };
    if ((await store.storeEvent({ id: eventId, type, payload: { event: type, created_at: at, payload: entities } })) !== 'processed') {
      try {
        await deps.process(eventId, type, entities, new Date(at * 1000).toISOString());
      } catch (err) {
        console.error('billing-checkout: saving an end failed', text(err));
        await store.markFailed(eventId, text(err), new Date(Date.now() + RETRY_MS)).catch((e) => console.error('billing-checkout: could not record failure', text(e)));
      }
    }
    return deps.savedEnd(ws, id);
  }

  /** From Razorpay's own answer. Without it the checkout works; only "not found" can never be proven for it. */
  async function rememberPlan(sub: RzpSubscription): Promise<void> {
    if (!sub.plan_id || !deps.savePlan) return;
    await deps.savePlan(sub.id, sub.plan_id).catch((err) => console.error('billing-checkout: could not save the plan of a subscription', text(err)));
  }

  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401);
    const caller = deps.createCallerClient(authHeader);
    const { data: userData, error: userError } = await caller.auth.getUser(authHeader.slice('Bearer '.length));
    if (userError || !userData.user) return json({ error: 'unauthorized' }, 401);
    const userId = userData.user.id;

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return json({ error: 'invalid_request' }, 400);
    }
    const parsed = Body.safeParse(raw);
    if (!parsed.success) return json({ error: 'invalid_request' }, 400);
    const { workspaceId, tier, interval, consent } = parsed.data;
    const dbInterval = DB_INTERVAL[interval];

    // Coach with the two-step rule, from the caller's own JWT; then the owner check inside the database function.
    const { data: coach, error: coachError } = await caller.rpc('is_coach_of', { ws: workspaceId });
    if (coachError) console.error('billing-checkout: coach check failed', coachError.code ?? '');
    if (coachError || coach !== true) return json({ error: 'forbidden' }, 403);

    const { data: prep, error: prepError } = await admin.rpc('billing_checkout_prepare', {
      p_ws: workspaceId, p_user: userId, p_tier: tier, p_interval: dbInterval,
    });
    if (prepError) {
      if (prepError.code === '42501') return json({ error: 'forbidden' }, 403);
      if (prepError.code === '55000' && REASONS.has(prepError.message)) return json({ error: prepError.message }, 409);
      console.error('billing-checkout: prepare failed', prepError.code ?? '');
      return json({ error: 'retry' }, 500);
    }
    const plan = prep as Prepared;
    if (!consent) return json({ error: 'consent_required' }, 409);
    if (consent.version !== plan.consent_version) return json({ error: 'consent_changed' }, 409);
    if (consent.amountMinor !== plan.amount_minor || consent.currency.toUpperCase() !== plan.currency.toUpperCase()) return json({ error: 'price_changed' }, 409);
    // "You pay today: Nothing" must still be true (or "today" still wrong): the trial can end while the coach reads.
    const startAt = seconds(plan.start_at);
    if (seconds(consent.firstPaymentAt) !== startAt) return json({ error: 'first_payment_changed', firstPaymentAt: plan.start_at }, 409);
    /** Saves the checkout and the agreement together. Null: saved. */
    const record = async (subscriptionId: string): Promise<Response | null> => {
      const { error } = await admin.rpc('billing_checkout_record', {
        p_ws: workspaceId, p_user: userId, p_subscription_id: subscriptionId, p_tier: tier, p_interval: dbInterval,
        p_consent_version: consent.version, p_amount_minor: consent.amountMinor, p_currency: consent.currency.toUpperCase(),
        p_first_payment_at: consent.firstPaymentAt,
      });
      if (!error) return null;
      if (error.code === '55000' && REASONS.has(error.message)) return json({ error: error.message }, 409);
      if (error.code === '22023' && error.message === 'unknown_consent_version') return json({ error: 'consent_changed' }, 409);
      console.error('billing-checkout: record failed', error.code ?? '');
      return json({ error: 'retry' }, 500);
    };
    if (!deps.api) {
      console.error('billing-checkout: refused:', deps.keyProblem ?? 'no Razorpay client');
      return json({ error: 'retry' }, 500);
    }

    try {
      // The plan Razorpay holds must still be the one the catalog prices (amount, currency, period): else refuse.
      const rzpPlan = await deps.api.getPlan(plan.plan_id);
      if (
        rzpPlan.id !== plan.plan_id ||
        rzpPlan.item?.amount !== plan.amount_minor ||
        (rzpPlan.item?.currency ?? '').toUpperCase() !== plan.currency.toUpperCase() ||
        rzpPlan.period !== interval ||
        rzpPlan.interval !== 1
      ) {
        console.error('billing-checkout: Razorpay plan does not match the catalog');
        return json({ error: 'plan_not_configured' }, 409);
      }
      // Read them all before ending any: one may have been approved while the webhook has not told us yet.
      const earlier: RzpSubscription[] = [];
      for (const id of plan.unapproved_subscription_ids ?? []) {
        const sub = await deps.api.getSubscription(id);
        if (sub.id !== id) throw new Error('razorpay answered with another subscription');
        if (sub.status === 'halted' || sub.status === 'paused') return json({ error: 'old_plan_not_ended' }, 409);
        // Approved or paying (or a status we don't know): never ended here, and nothing new is created.
        if (sub.status !== 'created' && !subscriptionEnded(sub)) return json({ error: 'subscription_pending' }, 409);
        earlier.push(sub);
      }
      // An unpaid subscription of the same plan from the last day is reused, not duplicated, if it also charges first when
      // the coach was told. Razorpay may name a time for one that starts at once: never later than now, then.
      const sameStart = (e: RzpSubscription) => (startAt === null ? (e.start_at ?? 0) * 1000 <= Date.now() : e.start_at === startAt);
      const reuse = earlier.find((e) => e.id === plan.reuse_subscription_id && e.status === 'created' && e.plan_id === plan.plan_id && sameStart(e));
      for (const sub of earlier) {
        if (sub !== reuse && !(await endUnapproved(deps.api, workspaceId, sub))) return json({ error: 'old_checkout_not_ended' }, 409);
      }
      // Each time it is handed out the coach has just ticked the box again: that is saved too. If not, it isn't handed out.
      if (reuse) {
        const refused = await record(reuse.id);
        if (refused) return refused;
        await rememberPlan(reuse);
        return json({ subscriptionId: reuse.id, keyId: deps.keyId });
      }
      const sub = await deps.api.createSubscription({
        plan_id: plan.plan_id,
        total_count: interval === 'yearly' ? 10 : 120,
        // Never approved: it ends at start_at, or else here (Razorpay's default is 30 years). A reused one is under a day old.
        ...(startAt ? { start_at: startAt } : { expire_by: Math.floor(Date.now() / 1000) + APPROVE_WITHIN_S }),
        notes: { workspace_id: workspaceId }, // for the dashboard only: the webhook never maps by notes
      });
      // Recorded before it is handed out, so the webhook can tell whose it is. If that fails nobody can approve it: it is
      // ended at once where Razorpay allows it, and otherwise ends by itself (see above).
      const refused = await record(sub.id);
      if (refused) {
        await deps.api.cancelSubscriptionNow(sub.id).catch((err) => console.error('billing-checkout: could not end the unused subscription', text(err)));
        return refused;
      }
      await rememberPlan(sub);
      return json({ subscriptionId: sub.id, keyId: deps.keyId });
    } catch (err) {
      console.error('billing-checkout: Razorpay failed', err instanceof Error ? err.message : String(err));
      return json({ error: 'retry' }, 502);
    }
  };
}

if (import.meta.main) {
  const env = Deno.env;
  const keyProblem = keyModeProblem(env);
  const keyId = env.get('RAZORPAY_KEY_ID') ?? '';
  const keySecret = env.get('RAZORPAY_KEY_SECRET') ?? '';
  const supabaseUrl = env.get('SUPABASE_URL')!;
  const publicKey = publishableKey(env);
  const admin = createClient(supabaseUrl, secretKey(env), { auth: { persistSession: false, autoRefreshToken: false } });
  const api = keyProblem || !keySecret ? null : createRazorpayApi(keyId, keySecret);
  const store = supabaseStore(admin);
  Deno.serve(
    withErrorReporting(
      'fn:billing-checkout',
      createHandler({
        supabaseAdmin: admin,
        createCallerClient: (authHeader) =>
          createClient(supabaseUrl, publicKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } }),
        api,
        keyId,
        keyProblem: keyProblem ?? (keySecret ? null : 'RAZORPAY_KEY_SECRET is missing'),
        store,
        process: createWebhookHandler({ store, webhookSecret: '', api, keyProblem }).process,
        savePlan: async (subscriptionId, planId) => {
          const { error } = await admin.rpc('billing_checkout_plan', { p_subscription_id: subscriptionId, p_plan_id: planId });
          if (error) throw new Error(`billing_checkout_plan: ${error.code ?? ''}`);
        },
        savedEnd: async (ws, subscriptionId) => {
          const { data, error } = await admin.from('billing_cancel_requests').select('id').eq('workspace_id', ws).eq('razorpay_subscription_id', subscriptionId).eq('status', 'confirmed').limit(1);
          if (error) throw new Error(error.message);
          return (data?.length ?? 0) > 0;
        },
      }),
    ),
  );
}
