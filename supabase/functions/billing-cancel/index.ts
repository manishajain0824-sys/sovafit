import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createHandler as createWebhookHandler, supabaseStore, type BillingStore } from '../billing-webhook/index.ts';
import { withErrorReporting } from '../_shared/report-error.ts';
import { publishableKey, secretKey } from '../_shared/keys.ts';
import { createRazorpayApi, keyModeProblem, subscriptionEnded, type RazorpayApi } from '../_shared/razorpay.ts';

// Cancels the signed-in coach's plan: Razorpay stops charging now, and the paid time stays. POST, the coach's JWT.
//   No body: anything sent is ignored. The workspace comes from the sign-in, the subscription from the database.
//   200 { state: 'cancelled', periodEnd }   saved; periodEnd = the plan runs until then, null = no paid time left
//   202 { state: 'saving' }        Razorpay says it is cancelled, but we could not save it yet (the retry job does)
//   202 { state: 'unconfirmed' }   no proof either way: the request stays open for the daily check (billing-retry)
//   401 no or bad JWT   403 not the workspace owner / not signed in with two-step
//   409 { error: <reason> }   nothing to cancel, comped, switched off, too many tries
//   500 { error: 'retry' }    nothing was asked of Razorpay
// Called by the web server, never from the browser, so there is no CORS preflight (no OPTIONS).
// This function never writes billing state: a stored event and billing_apply do, as for the webhook. An error from
// Razorpay's cancel call proves nothing (the answer may be lost); only reading the subscription as ended does.

export type Opened =
  | { state: 'already_cancelled'; period_end: string | null }
  | { state: 'open'; request_id: string; subscription_id: string; requested_at: string }
  | { state: 'refused'; reason: string };

/** What the function reads or asks of the database, so tests can fake it. */
export interface CancelDb {
  /** The workspace the coach website shows this person (requireCoach in apps/web: the oldest owner or staff membership). */
  workspaceOf(userId: string): Promise<string | null>;
  /** Opens the cancel request, or finds the one already open. Checks the owner and the switches. */
  open(ws: string, userId: string): Promise<Opened>;
  /** Which of these payments are saved already. */
  savedPayments(paymentIds: string[]): Promise<string[]>;
  /** The saved result: undefined until the end of this subscription is saved, then the end of the paid time (or null). */
  savedEnd(ws: string, subscriptionId: string): Promise<{ periodEnd: string | null } | undefined>;
}

export interface HandlerDeps {
  createCallerClient: (authHeader: string) => SupabaseClient;
  db: CancelDb;
  store: Pick<BillingStore, 'storeEvent' | 'markFailed'>;
  /** The webhook's processing of one stored event: it reads Razorpay again and applies what it says. */
  process: (eventId: string, type: string, payload: Record<string, unknown>, createdAt: string | null) => Promise<void>;
  /** Null when the key-mode guard refused the key. */
  api: RazorpayApi | null;
  keyProblem: string | null;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const REASONS = new Set(['billing_disabled', 'cancel_disabled', 'comped', 'nothing_to_cancel', 'too_many_attempts']);
const RETRY_MS = 5 * 60 * 1000;
/** Waits before each read after the cancel call: Razorpay may still be finishing it. */
const READ_WAITS_MS = [0, 1000, 2000];
/** Unseen payments are all stored; processing them stops here and the retry job does the rest. */
const PAYMENTS_BUDGET_MS = 8000;

const text = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 200);

export function createHandler({ createCallerClient, db, store, process, api, keyProblem, now = () => new Date(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: HandlerDeps) {
  /** Processes a stored event; a failure is left for the retry job. */
  async function run(id: string, type: string, entities: Record<string, unknown>, at: number): Promise<void> {
    try {
      await process(id, type, entities, new Date(at * 1000).toISOString());
    } catch (err) {
      console.error('billing-cancel: saving failed', text(err));
      await store.markFailed(id, text(err), new Date(now().getTime() + RETRY_MS)).catch((e) => console.error('billing-cancel: could not record failure', text(e)));
    }
  }

  /** Payments Razorpay took that we have not heard of. Never holds up the cancel: their own events come later too. */
  async function recordUnseenPayments(razorpay: RazorpayApi, subscriptionId: string): Promise<void> {
    try {
      const invoices = await razorpay.getSubscriptionInvoices(subscriptionId);
      const paid = invoices.flatMap((i) =>
        i.status === 'paid' && i.payment_id && i.subscription_id === subscriptionId && i.billing_start && i.billing_end && i.paid_at ? [{ id: i.payment_id, at: i.paid_at }] : []);
      if (paid.length === 0) return;
      const saved = new Set(await db.savedPayments(paid.map((p) => p.id)));
      const type = 'subscription.charged';
      // Oldest first, as their events would have come.
      const unseen = paid.filter((p) => !saved.has(p.id)).sort((a, b) => a.at - b.at)
        .map((p) => ({ id: `cancel_pay_${p.id}`, at: p.at, entities: { subscription: { entity: { id: subscriptionId } }, payment: { entity: { id: p.id } } } }));
      const todo = [];
      for (const e of unseen) {
        if ((await store.storeEvent({ id: e.id, type, payload: { event: type, created_at: e.at, payload: e.entities } })) !== 'processed') todo.push(e);
      }
      const started = now().getTime();
      for (const e of todo) {
        if (now().getTime() - started > PAYMENTS_BUDGET_MS) break;
        await run(e.id, type, e.entities, e.at);
      }
    } catch (err) {
      console.error('billing-cancel: could not check for unseen payments', text(err));
    }
  }

  /** How it ended ('completed', or 'cancelled', also for one that expired); null = not ended, or not readable. */
  async function readEnd(razorpay: RazorpayApi, subscriptionId: string): Promise<{ ended: string | null; status: string | null }> {
    try {
      const sub = await razorpay.getSubscription(subscriptionId);
      if (sub.id !== subscriptionId) return { ended: null, status: null };
      return { ended: subscriptionEnded(sub) ? (sub.status === 'completed' ? 'completed' : 'cancelled') : null, status: sub.status ?? null };
    } catch (err) {
      console.error('billing-cancel: read failed', text(err));
      return { ended: null, status: null };
    }
  }

  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401);
    const caller = createCallerClient(authHeader);
    const { data: userData, error: userError } = await caller.auth.getUser(authHeader.slice('Bearer '.length));
    if (userError || !userData.user) return json({ error: 'unauthorized' }, 401);
    const userId = userData.user.id;

    let ws: string | null;
    let opened: Opened;
    try {
      ws = await db.workspaceOf(userId);
      if (!ws) return json({ error: 'forbidden' }, 403);
      // Coach with the two-step rule, from the caller's own JWT; then the owner check inside the database function.
      const { data: coach, error: coachError } = await caller.rpc('is_coach_of', { ws });
      if (coachError) console.error('billing-cancel: coach check failed', coachError.code ?? '');
      if (coachError || coach !== true) return json({ error: 'forbidden' }, 403);
      // Before a request is opened: one that nobody can carry out would only make charges wait.
      if (!api) {
        console.error('billing-cancel: refused:', keyProblem ?? 'no Razorpay client');
        return json({ error: 'retry' }, 500);
      }
      opened = await db.open(ws, userId);
    } catch (err) {
      console.error('billing-cancel: could not open the request', text(err));
      return json({ error: 'retry' }, 500);
    }
    if (opened.state === 'refused') return opened.reason === 'forbidden' ? json({ error: 'forbidden' }, 403) : json({ error: opened.reason }, 409);
    if (opened.state === 'already_cancelled') return json({ state: 'cancelled', periodEnd: opened.period_end });

    const { subscription_id: subscriptionId, request_id: requestId } = opened;
    const before = await readEnd(api, subscriptionId);
    let ended = before.ended;
    // Not charged yet (a plan chosen in the trial): there are no payments to look for.
    if (before.status !== 'created' && before.status !== 'authenticated') await recordUnseenPayments(api, subscriptionId);
    if (!ended) {
      try {
        await api.cancelSubscriptionNow(subscriptionId);
      } catch (err) {
        console.error('billing-cancel: cancel call failed, reading again', text(err));
      }
      for (const wait of READ_WAITS_MS) {
        if (wait) await sleep(wait);
        ended = (await readEnd(api, subscriptionId)).ended;
        if (ended) break;
      }
    }
    // No proof that it was cancelled and none that it was not: the request stays open.
    if (!ended) return json({ state: 'unconfirmed' }, 202);

    try {
      const type = `subscription.${ended}`;
      const id = `cancel_${requestId}`;
      const at = Math.floor(now().getTime() / 1000);
      const entities = { subscription: { entity: { id: subscriptionId } } };
      if ((await store.storeEvent({ id, type, payload: { event: type, created_at: at, payload: entities } })) !== 'processed') await run(id, type, entities, at);
      // The answer is what is saved, never what we expect to be saved.
      const saved = await db.savedEnd(ws, subscriptionId);
      if (saved) return json({ state: 'cancelled', periodEnd: saved.periodEnd });
    } catch (err) {
      console.error('billing-cancel: cancelled at Razorpay but not saved', text(err));
    }
    return json({ state: 'saving' }, 202);
  };
}

export function supabaseCancelDb(admin: SupabaseClient, now: () => Date = () => new Date()): CancelDb {
  return {
    async workspaceOf(userId) {
      const { data, error } = await admin
        .from('workspace_members')
        .select('workspace_id')
        .eq('user_id', userId)
        .in('role', ['owner', 'staff'])
        .order('created_at', { ascending: true })
        .limit(1);
      if (error) throw new Error(error.message);
      return (data?.[0]?.workspace_id as string | undefined) ?? null;
    },
    async open(ws, userId) {
      const { data, error } = await admin.rpc('billing_cancel_open', { p_ws: ws, p_user: userId });
      if (error?.code === '42501') return { state: 'refused', reason: 'forbidden' };
      if (error?.code === '55000' && REASONS.has(error.message)) return { state: 'refused', reason: error.message };
      if (error) throw new Error(`billing_cancel_open: ${error.code ?? ''}`);
      return data as Opened;
    },
    async savedPayments(ids) {
      const { data, error } = await admin.from('billing_payments').select('razorpay_payment_id').in('razorpay_payment_id', ids);
      if (error) throw new Error(error.message);
      return (data ?? []).map((r) => r.razorpay_payment_id as string);
    },
    async savedEnd(ws, subscriptionId) {
      const request = await admin.from('billing_cancel_requests').select('id').eq('workspace_id', ws).eq('razorpay_subscription_id', subscriptionId).eq('status', 'confirmed').limit(1);
      if (request.error) throw new Error(request.error.message);
      if (!request.data?.[0]) return undefined;
      const { data, error } = await admin.from('workspace_billing').select('status, tier_code, current_period_end').eq('workspace_id', ws).limit(1);
      if (error) throw new Error(error.message);
      const b = data?.[0];
      // The same rule as billing_cancel_open's period_end, so asking twice gives the same answer.
      const running = b?.status === 'cancelled' && b.tier_code !== 'free' && b.current_period_end && Date.parse(b.current_period_end) > now().getTime();
      return { periodEnd: running ? (b.current_period_end as string) : null };
    },
  };
}

if (import.meta.main) {
  const env = Deno.env;
  const keyId = env.get('RAZORPAY_KEY_ID') ?? '';
  const keySecret = env.get('RAZORPAY_KEY_SECRET') ?? '';
  const keyProblem = keyModeProblem(env) ?? (keySecret ? null : 'RAZORPAY_KEY_SECRET is missing');
  const api = keyProblem ? null : createRazorpayApi(keyId, keySecret);
  const supabaseUrl = env.get('SUPABASE_URL')!;
  const publicKey = publishableKey(env);
  const admin = createClient(supabaseUrl, secretKey(env), { auth: { persistSession: false, autoRefreshToken: false } });
  const store = supabaseStore(admin);
  Deno.serve(
    withErrorReporting(
      'fn:billing-cancel',
      createHandler({
        createCallerClient: (authHeader) =>
          createClient(supabaseUrl, publicKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } }),
        db: supabaseCancelDb(admin),
        store,
        process: createWebhookHandler({ store, webhookSecret: '', api, keyProblem }).process,
        api,
        keyProblem,
      }),
    ),
  );
}
