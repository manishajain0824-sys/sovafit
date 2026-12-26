import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { createHandler as createWebhookHandler, supabaseStore, type BillingStore } from '../billing-webhook/index.ts';
import { withErrorReporting } from '../_shared/report-error.ts';
import { publishableKey, secretKey } from '../_shared/keys.ts';
import { createRazorpayApi, keyModeProblem, readSubscription, type RazorpayApi, type SubscriptionAnswer } from '../_shared/razorpay.ts';

// "Check with Razorpay" on the admin site: reads one subscription now and saves the answer. POST, the admin's JWT.
//   body { subscriptionId }   it must be one of ours; the workspace and the plan come from the database
//   200 { answer, status, saved, deleteAllowedUntil }
//       ended       saved = our record now says so (then it no longer blocks deleting the coach); false: the retry job saves it
//       there       it may still charge
//       not_found   Razorpay doesn't know it. deleteAllowedUntil: proven with the right key, a deletion is allowed until
//                   then. Null: not proven, or we know that it was approved once; it keeps blocking
//       unreadable  no answer, or one we don't understand
//   400 bad request   401 no or bad JWT   403 not an owner admin / not signed in with two-step
//   428 { error: 'fresh_code' }   the admin's last 6-digit code is over 10 minutes old, as for the other owner changes
//   404 not one of our subscriptions   500 { error: 'retry' }   the answer could not be saved: nothing changed
// It never cancels, refunds or changes anything at Razorpay. A press proves nothing: only Razorpay's answer counts, and an
// end is read a second time by the webhook's own processing before billing_apply saves it. Called by the admin site's
// server, never from the browser, so there is no CORS preflight (no OPTIONS).

const Body = z.object({ subscriptionId: z.string().regex(/^[A-Za-z0-9_]{1,40}$/) });

export interface HandlerDeps {
  /** Service role. */
  supabaseAdmin: SupabaseClient;
  /** Runs as the caller (their JWT), for the owner check. */
  createCallerClient: (authHeader: string) => SupabaseClient;
  /** Null when the key-mode guard refused the key. */
  api: Pick<RazorpayApi, 'getSubscription' | 'getPlan'> | null;
  keyProblem: string | null;
  store: Pick<BillingStore, 'storeEvent' | 'markFailed' | 'endSaved'>;
  /** The webhook's processing of one stored event: it reads Razorpay again and applies what it says. */
  process: (eventId: string, type: string, payload: Record<string, unknown>, createdAt: string | null) => Promise<void>;
  now?: () => Date;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const RETRY_MS = 5 * 60 * 1000;
const text = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 200);

export function createHandler({ supabaseAdmin: admin, createCallerClient, api, keyProblem, store, process, now = () => new Date() }: HandlerDeps) {
  /** Saves an end the way the webhook does. True only when our record says so. */
  async function saveEnd(id: string, status: string): Promise<boolean> {
    try {
      if (await store.endSaved(id)) return true;
      const type = status === 'completed' ? 'subscription.completed' : 'subscription.cancelled';
      const at = Math.floor(now().getTime() / 1000);
      const eventId = `check_${id}_${status}_${at}`;
      const entities = { subscription: { entity: { id } } };
      if ((await store.storeEvent({ id: eventId, type, payload: { event: type, created_at: at, payload: entities } })) !== 'processed') {
        try {
          await process(eventId, type, entities, new Date(at * 1000).toISOString());
        } catch (err) {
          console.error('billing-check: saving an end failed', text(err));
          await store.markFailed(eventId, text(err), new Date(now().getTime() + RETRY_MS));
        }
      }
      return await store.endSaved(id);
    } catch (err) {
      console.error('billing-check: ended at Razorpay but not saved', text(err));
      return false;
    }
  }

  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401);
    const caller = createCallerClient(authHeader);
    const { data: userData, error: userError } = await caller.auth.getUser(authHeader.slice('Bearer '.length));
    if (userError || !userData.user) return json({ error: 'unauthorized' }, 401);
    const adminId = userData.user.id;
    // Owner admin with two-step and a code from the last 10 minutes, from the caller's own JWT (as admin-coach's delete).
    // The database functions check the owner again by id.
    const { data: fresh, error: ownerError } = await caller.rpc('admin_require_owner_fresh');
    if (ownerError?.message === 'admin: fresh code needed') return json({ error: 'fresh_code' }, 428);
    if (ownerError || fresh !== true) {
      if (ownerError && ownerError.code !== '42501') console.error('billing-check: owner check failed', ownerError.code ?? '');
      return json({ error: 'forbidden' }, 403);
    }

    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: 'invalid_request' }, 400);
    const { subscriptionId } = parsed.data;
    const target = await admin.rpc('billing_check_target', { p_admin: adminId, p_subscription_id: subscriptionId });
    if (target.error) {
      if (target.error.code === '42501') return json({ error: 'forbidden' }, 403);
      if (target.error.code === 'P0002') return json({ error: 'unknown_subscription' }, 404);
      console.error('billing-check: could not look up the subscription', target.error.code ?? '');
      return json({ error: 'retry' }, 500);
    }
    if (!api) console.error('billing-check: refused:', keyProblem ?? 'no Razorpay client');

    // No usable key: an answer we don't have, saved and audited as such.
    const read: SubscriptionAnswer = api
      ? await readSubscription(api, subscriptionId, (target.data as { plan_id: string | null }).plan_id)
      : { answer: 'unreadable', status: null };
    const saved = read.answer === 'ended' && (await saveEnd(subscriptionId, read.status));
    const { data, error } = await admin.rpc('billing_check_save', {
      p_admin: adminId, p_subscription_id: subscriptionId, p_answer: read.answer, p_status: read.status,
      p_plan_id: read.answer === 'not_found' ? read.planId : null,
    });
    if (error) {
      console.error('billing-check: could not save the answer', error.code ?? '');
      return json({ error: 'retry' }, 500);
    }
    const until = (data as { delete_allowed_until: string | null } | null)?.delete_allowed_until ?? null;
    return json({ answer: read.answer, status: read.status, saved, deleteAllowedUntil: until });
  };
}

if (import.meta.main) {
  const env = Deno.env;
  const keySecret = env.get('RAZORPAY_KEY_SECRET') ?? '';
  const keyProblem = keyModeProblem(env) ?? (keySecret ? null : 'RAZORPAY_KEY_SECRET is missing');
  const api = keyProblem ? null : createRazorpayApi(env.get('RAZORPAY_KEY_ID') ?? '', keySecret);
  const supabaseUrl = env.get('SUPABASE_URL')!;
  const publicKey = publishableKey(env);
  const admin = createClient(supabaseUrl, secretKey(env), { auth: { persistSession: false, autoRefreshToken: false } });
  const store = supabaseStore(admin);
  Deno.serve(
    withErrorReporting(
      'fn:billing-check',
      createHandler({
        supabaseAdmin: admin,
        createCallerClient: (authHeader) =>
          createClient(supabaseUrl, publicKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } }),
        api,
        keyProblem,
        store,
        process: createWebhookHandler({ store, webhookSecret: '', api, keyProblem }).process,
      }),
    ),
  );
}
