import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { withErrorReporting } from '../_shared/report-error.ts';
import { publishableKey, secretKey } from '../_shared/keys.ts';
import { createRazorpayApi, keyModeProblem, type RazorpayApi } from '../_shared/razorpay.ts';

// Starts a Razorpay subscription for the signed-in coach (billing plan §1.2, §1.7, §4). POST, the coach's JWT.
//   body { workspaceId, tier: 'solo'|'pro'|'studio', interval: 'monthly'|'yearly' }
//   200 { subscriptionId, keyId }   keyId is Razorpay's public key id, handed to Checkout
//   401 no or bad JWT   403 not the workspace owner / not signed in with two-step
//   409 { error: <reason> }  billing off, USD checkout off, already subscribed, plan not set up, comped
//   502/500 { error: 'retry' }
// Calls are made by the web server (a server action), never from the browser, so there is no CORS preflight (no OPTIONS).
// A double tap can create two unpaid subscriptions before the first is recorded; the hourly cap bounds it and the page
// disables the button while a call is running.
// The browser never sends a price, plan id, currency or start date: the database picks the plan from billing_tiers by
// the workspace's own market (public.billing_checkout_prepare, owner only). Entitlement is granted only by the webhook.

const Body = z.object({
  workspaceId: z.uuid(),
  tier: z.enum(['solo', 'pro', 'studio']),
  interval: z.enum(['monthly', 'yearly']),
});

export interface HandlerDeps {
  supabaseAdmin: SupabaseClient;
  createCallerClient: (authHeader: string) => SupabaseClient;
  /** Null when the key-mode guard refused the key. */
  api: RazorpayApi | null;
  keyId: string;
  keyProblem: string | null;
}

type Prepared = {
  plan_id: string;
  amount_minor: number;
  currency: string;
  market: string;
  start_at: string | null;
  reuse_subscription_id: string | null;
  recent_subscription_ids?: string[];
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
// The database enum is 'month' | 'year'; the request says monthly / yearly.
const DB_INTERVAL = { monthly: 'month', yearly: 'year' } as const;
const REASONS = new Set(['subscription_pending', 'too_many_attempts', 'billing_disabled', 'comped', 'usd_checkout_off', 'already_subscribed', 'subscription_pending', 'plan_not_configured']);

/** How long a coach has to approve a new subscription. */
const APPROVE_WITHIN_S = 48 * 60 * 60;

export function createHandler(deps: HandlerDeps) {
  const { supabaseAdmin: admin } = deps;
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
    const { workspaceId, tier, interval } = parsed.data;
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
      // A subscription we handed out earlier may already be paid at Razorpay while the webhook has not linked it yet:
      // then nothing new is created (a second tap would be a second subscription, a second payment).
      for (const recent of plan.recent_subscription_ids ?? []) {
        const earlier = await deps.api.getSubscription(recent);
        // Only a subscription that is (or may become) a paid one blocks; a cancelled, expired or completed one does not (an unknown status still blocks: the safe side).
        if (!earlier.status || ['authenticated', 'active', 'pending', 'halted', 'paused'].includes(earlier.status)) return json({ error: 'subscription_pending' }, 409);
      }
      // An unpaid subscription of the same plan from the last day is reused, not duplicated.
      if (plan.reuse_subscription_id) {
        const existing = await deps.api.getSubscription(plan.reuse_subscription_id);
        if (existing.id === plan.reuse_subscription_id && existing.status === 'created' && existing.plan_id === plan.plan_id) {
          return json({ subscriptionId: existing.id, keyId: deps.keyId });
        }
      }
      const startAt = plan.start_at ? Math.floor(new Date(plan.start_at).getTime() / 1000) : undefined;
      const sub = await deps.api.createSubscription({
        plan_id: plan.plan_id,
        total_count: interval === 'yearly' ? 10 : 120,
        // Never approved: it ends at start_at, or else here (Razorpay's default is 30 years). A reused one is under a day old.
        ...(startAt ? { start_at: startAt } : { expire_by: Math.floor(Date.now() / 1000) + APPROVE_WITHIN_S }),
        notes: { workspace_id: workspaceId }, // for the dashboard only: the webhook never maps by notes
      });
      // Recorded before it is handed out, so the webhook can tell whose it is. A failure leaves an unpaid subscription
      // Razorpay will expire; nothing is charged.
      const { error: recordError } = await admin.rpc('billing_checkout_record', {
        p_ws: workspaceId, p_user: userId, p_subscription_id: sub.id, p_tier: tier, p_interval: dbInterval,
      });
      if (recordError) {
        console.error('billing-checkout: record failed', recordError.code ?? '');
        return json({ error: 'retry' }, 500);
      }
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
  Deno.serve(
    withErrorReporting(
      'fn:billing-checkout',
      createHandler({
        supabaseAdmin: createClient(supabaseUrl, secretKey(env), { auth: { persistSession: false, autoRefreshToken: false } }),
        createCallerClient: (authHeader) =>
          createClient(supabaseUrl, publicKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } }),
        api: keyProblem || !keySecret ? null : createRazorpayApi(keyId, keySecret),
        keyId,
        keyProblem: keyProblem ?? (keySecret ? null : 'RAZORPAY_KEY_SECRET is missing'),
      }),
    ),
  );
}
