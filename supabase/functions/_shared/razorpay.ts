// Razorpay client for Edge Functions (billing plan §1.3, §4). fetch only, no SDK. Keys come from the function's secrets
// (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET) and are never logged or returned.

type Env = { get(key: string): string | undefined };

export type KeyMode = 'test' | 'live';

/** rzp_test_... -> test, rzp_live_... -> live, anything else -> null. */
export function keyMode(keyId: string | undefined | null): KeyMode | null {
  if (!keyId) return null;
  if (keyId.startsWith('rzp_test_')) return 'test';
  if (keyId.startsWith('rzp_live_')) return 'live';
  return null;
}

/**
 * The key-mode guard: production only ever uses a live key, everything else (staging, local, SOVAFIT_ENV unset) only a
 * test key. Returns the reason it refuses, or null when the key is allowed.
 */
export function keyModeProblem(env: Env): string | null {
  const mode = keyMode(env.get('RAZORPAY_KEY_ID'));
  if (!mode) return 'RAZORPAY_KEY_ID is missing or not a Razorpay key';
  const production = env.get('SOVAFIT_ENV') === 'production';
  if (production && mode !== 'live') return 'production refuses a test key';
  if (!production && mode !== 'test') return 'a live key is refused outside production';
  return null;
}

const enc = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** HMAC-SHA256 of the exact bytes received, hex. Never re-serialise the body first. */
export async function hmacHex(raw: Uint8Array<ArrayBuffer>, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, raw));
}

/** Constant-time: compares SHA-256 digests (always 32 bytes) so neither content nor length leaks. */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const da = new Uint8Array(x);
  const db = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < da.length; i++) diff |= da[i]! ^ db[i]!;
  return diff === 0;
}

export async function verifyWebhookSignature(raw: Uint8Array<ArrayBuffer>, signature: string | null, secret: string): Promise<boolean> {
  if (!secret || !signature) return false;
  return sameSecret((await hmacHex(raw, secret)).toLowerCase(), signature.trim().toLowerCase());
}

// The parts of Razorpay's objects the webhook reads. Everything is optional: the API's answer is checked, never assumed.
export interface RzpSubscription {
  id: string;
  plan_id?: string;
  status?: string;
  current_end?: number | null;
  current_start?: number | null;
  /** When the first payment is taken; a new one without it starts at once. */
  start_at?: number | null;
  /** When it was cancelled or completed. */
  ended_at?: number | null;
}
export interface RzpPayment {
  id: string;
  amount?: number;
  currency?: string;
  status?: string;
  method?: string;
  invoice_id?: string | null;
  fee?: number | null;
  created_at?: number;
  amount_refunded?: number;
  refund_status?: string | null;
  vpa?: string | null;
  card?: { network?: string; last4?: string; international?: boolean } | null;
}
export interface RzpPlan {
  id: string;
  period?: string;
  interval?: number;
  item?: { amount?: number; currency?: string };
}
export interface RzpDispute {
  id: string;
  payment_id?: string;
  status?: string;
}
export interface RzpInvoice {
  id: string;
  subscription_id?: string | null;
  payment_id?: string | null;
  status?: string;
  /** The period this invoice pays for, and when it was paid. */
  billing_start?: number | null;
  billing_end?: number | null;
  paid_at?: number | null;
}

/** Ended at Razorpay: it never charges again and never restarts (expired: never approved in time). Any other or unknown status is not proof. */
export function subscriptionEnded(sub: RzpSubscription): boolean {
  return sub.status === 'cancelled' || sub.status === 'completed' || sub.status === 'expired';
}

/**
 * Razorpay answered, and said that this id doesn't exist for this key. On its own that proves nothing: a test id asked
 * with a live key, or another account's key, gets the same answer. readSubscription does the proof.
 */
export class RazorpayNotFound extends Error {}

/** Razorpay's answer to an unknown id: 400, BAD_REQUEST_ERROR, "The id provided does not exist". Anything else is a failed call. */
function saysNotFound(status: number, body: unknown): boolean {
  const error = (body as { error?: { code?: unknown; description?: unknown } } | null)?.error;
  return status === 400 && error?.code === 'BAD_REQUEST_ERROR' && typeof error.description === 'string' && /^the id provided does not exist\.?$/i.test(error.description.trim());
}

/** What one fresh look at a subscription says. Only 'ended' and 'not_found' with a planId can prove anything. */
export type SubscriptionAnswer =
  | { answer: 'ended' | 'there'; status: string }
  /** planId: the subscription's own plan, which the same key could read in between two "not found" answers. Null: not proven. */
  | { answer: 'not_found'; status: null; planId: string | null }
  | { answer: 'unreadable'; status: string | null };

/** Every status that means "still there". Another or no status proves nothing. */
const THERE = new Set(['created', 'authenticated', 'active', 'pending', 'halted', 'paused']);

/**
 * Reads a subscription, never changes it. planId is the plan it was made on, saved when it was made. A subscription only
 * exists in the account and mode (test or live) of its plan, so a key that reads that plan is the right one to ask.
 */
export async function readSubscription(api: Pick<RazorpayApi, 'getSubscription' | 'getPlan'>, id: string, planId: string | null): Promise<SubscriptionAnswer> {
  const read = async (): Promise<SubscriptionAnswer> => {
    try {
      const sub = await api.getSubscription(id);
      if (sub.id !== id) return { answer: 'unreadable', status: null };
      if (subscriptionEnded(sub)) return { answer: 'ended', status: sub.status! };
      return THERE.has(sub.status ?? '') ? { answer: 'there', status: sub.status! } : { answer: 'unreadable', status: sub.status ?? null };
    } catch (err) {
      return err instanceof RazorpayNotFound ? { answer: 'not_found', status: null, planId: null } : { answer: 'unreadable', status: null };
    }
  };
  const first = await read();
  if (first.answer !== 'not_found' || !planId) return first;
  const plan = await api.getPlan(planId).catch(() => null);
  if (plan?.id !== planId) return first;
  const second = await read();
  return second.answer === 'not_found' ? { ...second, planId } : second;
}

/** One page of invoices. A full page may not be the whole list. */
export const INVOICE_PAGE = 100;

/**
 * The payments Razorpay lists for the period this payment paid for, or a later one (this payment included). Null when
 * the list can't prove it: then a refund is only flagged and never ends a plan.
 */
export function periodPaymentIds(invoices: RzpInvoice[], paymentId: string): string[] | null {
  if (invoices.length >= INVOICE_PAGE) return null;
  const paid = invoices.filter((i) => i.status === 'paid');
  const mine = paid.find((i) => i.payment_id === paymentId);
  if (!mine?.billing_start || !mine.billing_end || mine.billing_start >= mine.billing_end) return null;
  const ids: string[] = [];
  for (const i of paid) {
    if (!i.payment_id || !i.billing_start || !i.billing_end) return null;
    if (i.billing_end > mine.billing_start) ids.push(i.payment_id);
  }
  return ids;
}

export interface RazorpayApi {
  getSubscription(id: string): Promise<RzpSubscription>;
  getPayment(id: string): Promise<RzpPayment>;
  getInvoice(id: string): Promise<RzpInvoice>;
  /** The subscription's invoices, at most INVOICE_PAGE. */
  getSubscriptionInvoices(subscriptionId: string): Promise<RzpInvoice[]>;
  getDispute(id: string): Promise<RzpDispute>;
  getPlan(id: string): Promise<RzpPlan>;
  createSubscription(input: { plan_id: string; total_count: number; start_at?: number; expire_by?: number; notes?: Record<string, string> }): Promise<RzpSubscription>;
  /** Cancels at once (not at cycle end). An error is not proof that it failed: read the subscription again. */
  cancelSubscriptionNow(id: string): Promise<void>;
}

/** Every Razorpay call gives up after this long (a hung API must not hold the webhook open). */
export const API_TIMEOUT_MS = 4000;

export function createRazorpayApi(keyId: string, keySecret: string, fetchFn: typeof fetch = fetch): RazorpayApi {
  const auth = `Basic ${btoa(`${keyId}:${keySecret}`)}`;
  const call = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const res = await fetchFn(`https://api.razorpay.com/v1/${path}`, { ...init, headers: { ...init.headers, authorization: auth }, signal: AbortSignal.timeout(API_TIMEOUT_MS) });
    // The message has the status only: never the body (it can carry customer details) and never the key.
    if (!res.ok) {
      const message = `razorpay ${path.split(/[/?]/)[0]} call failed (${res.status})`;
      throw saysNotFound(res.status, await res.json().catch(() => null)) ? new RazorpayNotFound(message) : new Error(message);
    }
    return (await res.json()) as T;
  };
  const get = <T>(path: string) => call<T>(path);
  const id = (s: string) => encodeURIComponent(s);
  return {
    getSubscription: (s) => get(`subscriptions/${id(s)}`),
    getPayment: (p) => get(`payments/${id(p)}`),
    getInvoice: (i) => get(`invoices/${id(i)}`),
    getSubscriptionInvoices: async (s) => {
      const list = await get<{ items?: unknown }>(`invoices?subscription_id=${id(s)}&count=${INVOICE_PAGE}`);
      // Anything but a list is a failed read, never "no invoices".
      if (!Array.isArray(list.items)) throw new Error('razorpay invoices call failed (no list)');
      return list.items as RzpInvoice[];
    },
    getDispute: (d) => get(`disputes/${id(d)}`),
    getPlan: (p) => get(`plans/${id(p)}`),
    createSubscription: (input) =>
      call<RzpSubscription>('subscriptions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ quantity: 1, customer_notify: 1, ...input }),
      }),
    cancelSubscriptionNow: async (s) => {
      await call(`subscriptions/${id(s)}/cancel`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ cancel_at_cycle_end: 0 }),
      });
    },
  };
}
