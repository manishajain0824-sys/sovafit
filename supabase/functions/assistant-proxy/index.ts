// assistant-proxy: the only path from the coach website to the model provider for the coach assistant (Sova).
//
// GET  -> { on: true, workspaceId } or { on: false } for the signed-in caller, so the website can show or hide the launcher. No model request.
//         With ?for=client (the phone app): { on } for the signed-in client's own coach, no workspace id.
// POST -> one model call for the conversation in the body; the browser runs the tool loop (read tools run in the
//         browser with the coach's own token, under row-level security) and sends the next turn back here.
//
// Switched off for everyone unless the secret SOVA_ANTHROPIC_API_KEY is set. Then on per coach: an admin adds the
// coach on the admin dashboard (assistant_access, 20261231240000_assistant_access.sql; at most 2 workspaces). Access
// and the caller's workspaces come from the database with the caller's own token (my_assistant_workspace(), null
// unless the coach's session passed two-step), never from the request. Any error in that check = off.
//
// The request to the provider is built entirely here (packages/shared/src/assistant): fixed model, fixed system prompt
// and tool list, output and size caps, a per-request spend bound. Nothing from the browser is passed through except
// the cleaned conversation turns. No request body, key or provider error text is logged or returned: only codes.
//
// Limits: before every model call the proxy asks the database to count it, with the service role: the function is not
// callable by website users (assistant_start_call, 20261231260000_assistant_refunds.sql): per coach a minute and a day,
// per workspace a day and a global day ceiling; it also refuses a coach without access. Over a limit, or if that check
// errors or is missing, no model call is made (fails closed). The website gets which limit it was, and how many calls
// the coach has left today (`quota`). A call the provider failed is given back (assistant_refund_call), at most once.

import Anthropic from '@anthropic-ai/sdk';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ASSISTANT_LIMITS, assistantReply, buildAssistantRequest, type AssistantRequestError } from '@caltracker/shared';
import { withErrorReporting } from '../_shared/report-error.ts';
import { publishableKey, secretKey } from '../_shared/keys.ts';
import { clientSwitch, sovaReachesClient } from './client-switch.ts';

const PROVIDER_URL = 'https://api.anthropic.com';
const TIMEOUT_MS = 60_000;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

export type HandlerDeps = {
  /** SOVA_ANTHROPIC_API_KEY. Missing or empty = off for everyone. */
  apiKey: string | undefined;
  /** A database client acting as the caller (their token, publishable key: row-level security applies). */
  asCaller: (token: string) => SupabaseClient;
  /** A service-role client, used only to count a call, give it back or read the count, for a caller already checked. */
  asService: () => SupabaseClient;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
  maxRetries?: number;
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } });
const fail = (status: number, error: string) => json(status, { error });

const REQUEST_ERROR_STATUS: Record<AssistantRequestError, number> = {
  bad_request: 400,
  model_not_allowed: 400,
  call_cap: 429,
  too_large: 413,
  spend_cap: 413,
};

type Caller = { kind: 'ok'; userId: string; workspaces: string[]; db: SupabaseClient } | { kind: 'sign_in' } | { kind: 'error' };

async function caller(req: Request, deps: HandlerDeps): Promise<Caller> {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return { kind: 'sign_in' };
  const db = deps.asCaller(token);
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth.user) return { kind: 'sign_in' };
  const { data, error } = await db.rpc('my_coach_workspaces');
  if (error || !Array.isArray(data)) return { kind: 'error' };
  return { kind: 'ok', db, userId: auth.user.id, workspaces: data.filter((ws): ws is string => typeof ws === 'string') };
}

/** What assistant_start_call answers when a limit is reached: the website gets the same code. */
const LIMIT_CODES = ['rate_limited', 'coach_daily_limit', 'workspace_daily_limit', 'global_daily_limit'];

/** The coach's count today. `reached` names the daily limit that stops the next call, or null. */
type Quota = { limit: number; left: number; reached: 'coach_day' | 'workspace_day' | 'global_day' | null; resetsAt: string };

function quotaOf(raw: unknown): Quota | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const q = raw as Record<string, unknown>;
  if (typeof q.limit !== 'number' || typeof q.left !== 'number' || typeof q.resets_at !== 'string') return undefined;
  const reached = q.reached === 'coach_day' || q.reached === 'workspace_day' || q.reached === 'global_day' ? q.reached : null;
  return { limit: q.limit, left: q.left, reached, resetsAt: q.resets_at };
}

/** The count without using a call. Only for display: when the database can't say, the website shows no count. */
async function readQuota(db: SupabaseClient, workspaceId: string, coachId: string): Promise<Quota | undefined> {
  const { data, error } = await db.rpc('assistant_quota', { p_workspace: workspaceId, p_coach: coachId });
  return error ? undefined : quotaOf(data);
}

/**
 * The caller's own coach workspace with Sova, from the database (their token). 'error' when the database can't say:
 * the caller then treats it as off.
 */
async function accessWorkspace(db: SupabaseClient): Promise<string | null | 'error'> {
  const { data, error } = await db.rpc('my_assistant_workspace');
  if (error) return 'error';
  return typeof data === 'string' ? data.toLowerCase() : null;
}

/** Counts one model call in the database. Anything but 'ok' refuses it, an error or a missing function too. */
async function startCall(db: SupabaseClient, workspaceId: string, coachId: string): Promise<{ refused: Response } | { callId: string; quota?: Quota }> {
  const { data, error } = await db.rpc('assistant_start_call', { p_workspace: workspaceId, p_coach: coachId });
  if (error) {
    console.error(`assistant-proxy: limit check failed ${typeof error.code === 'string' ? error.code : ''}`);
    return { refused: fail(503, 'server_error') };
  }
  const answer = (data ?? {}) as { result?: unknown; call_id?: unknown; quota?: unknown };
  const quota = quotaOf(answer.quota);
  if (answer.result === 'ok' && typeof answer.call_id === 'string') return { callId: answer.call_id, quota };
  // Access removed between the check and the count.
  if (answer.result === 'no_access') return { refused: fail(403, 'assistant_off') };
  if (typeof answer.result === 'string' && LIMIT_CODES.includes(answer.result)) return { refused: json(429, { error: answer.result, quota }) };
  return { refused: fail(503, 'server_error') };
}

/**
 * Gives a counted call back after a failure. `charged`: the provider may have billed it, so the everyone ceiling keeps
 * it. If this fails, the coach has one call fewer today; the answer they get is the same.
 */
async function refundCall(db: SupabaseClient, callId: string, charged: boolean): Promise<void> {
  try {
    const { error } = await db.rpc('assistant_refund_call', { p_call: callId, p_charged: charged });
    if (error) console.error(`assistant-proxy: refund failed ${typeof error.code === 'string' ? error.code : ''}`);
  } catch {
    console.error('assistant-proxy: refund failed');
  }
}

/** Only an error status from the provider means it did no work. After a timeout or a dropped connection it may have. */
const mayBeCharged = (error: unknown) => !(error instanceof Anthropic.APIError && typeof error.status === 'number');

/** Maps a provider failure to a fixed code. Only the status number is ever looked at, never the message. */
function providerFailure(error: unknown): Response {
  if (error instanceof Anthropic.APIConnectionError) return fail(504, 'provider_unreachable');
  const status = error instanceof Anthropic.APIError && typeof error.status === 'number' ? error.status : 0;
  console.error(`assistant-proxy: provider status ${status}`);
  if (status === 429) return fail(429, 'provider_busy');
  if (status === 401 || status === 403) return fail(503, 'assistant_unavailable');
  if (status >= 500) return fail(503, 'provider_unavailable');
  if (status >= 400) return fail(502, 'provider_rejected');
  return fail(504, 'provider_unreachable');
}

export function createHandler(deps: HandlerDeps) {
  const doFetch = deps.fetch ?? globalThis.fetch;
  const client = deps.apiKey
    ? new Anthropic({
        apiKey: deps.apiKey,
        authToken: null,
        baseURL: PROVIDER_URL,
        logLevel: 'off',
        maxRetries: deps.maxRetries ?? 1,
        timeout: TIMEOUT_MS,
        fetch: (url: string | URL | Request, init?: RequestInit) => doFetch(url, { ...init, redirect: 'error' }),
      })
    : null;

  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (req.method !== 'GET' && req.method !== 'POST') return fail(405, 'method');

    // Fails closed before any other work: no key means off for everyone.
    if (req.method === 'GET') {
      if (!client) return json(200, { on: false });
      const who = await caller(req, deps);
      if (who.kind === 'sign_in') return fail(401, 'sign_in');
      if (new URL(req.url).searchParams.get('for') === 'client') {
        return json(200, { on: who.kind === 'ok' && (await sovaReachesClient(who.db)) });
      }
      // The website scopes every read tool and the send to this workspace. Same checks as a send, so both agree.
      const workspaceId = who.kind === 'ok' && who.workspaces.length > 0 ? await accessWorkspace(who.db) : null;
      if (who.kind !== 'ok' || !workspaceId || workspaceId === 'error') return json(200, { on: false });
      return json(200, { on: true, workspaceId, quota: await readQuota(deps.asService(), workspaceId, who.userId) });
    }
    if (!client) return fail(503, 'assistant_off');

    const length = Number(req.headers.get('content-length') ?? '0');
    if (length > ASSISTANT_LIMITS.maxRequestBytes) return fail(413, 'too_large');

    const who = await caller(req, deps);
    if (who.kind === 'sign_in') return fail(401, 'sign_in');
    if (who.kind === 'error') return fail(503, 'server_error');
    if (who.workspaces.length === 0) return fail(403, 'not_coach');
    const workspaceId = await accessWorkspace(who.db);
    if (workspaceId === 'error') return fail(503, 'server_error');
    if (!workspaceId) return fail(403, 'assistant_off');

    const text = await req.text();
    if (new TextEncoder().encode(text).length > ASSISTANT_LIMITS.maxRequestBytes) return fail(413, 'too_large');
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return fail(400, 'bad_request');
    }
    const built = buildAssistantRequest(raw, { now: deps.now?.() ?? new Date() });
    if (!built.ok) return fail(REQUEST_ERROR_STATUS[built.code], built.code);

    // A client who switched the assistant off: nothing about them leaves, from any part of the conversation.
    const gate = await clientSwitch(who.db, workspaceId, built.body.messages);
    if (gate !== 'ok') return gate === 'client_off' ? fail(403, 'client_off') : fail(503, 'server_error');

    const service = deps.asService();
    const call = await startCall(service, workspaceId, who.userId);
    if ('refused' in call) return call.refused;

    let response: unknown;
    try {
      // The body is typed by our own builder; the SDK's params type is wider than what we send.
      response = await client.messages.create(built.body as unknown as Anthropic.MessageCreateParamsNonStreaming);
    } catch (error) {
      await refundCall(service, call.callId, mayBeCharged(error));
      return providerFailure(error);
    }
    const reply = assistantReply(response);
    // An answer the website can't use (or an empty one) is a failed question too, but the provider did bill it.
    if (!reply.ok || reply.reply.content.length === 0) {
      await refundCall(service, call.callId, true);
      return fail(502, 'bad_model_output');
    }
    return json(200, { ...reply.reply, quota: call.quota });
  };
}

if (import.meta.main) {
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const asCaller = (token: string) =>
    createClient(SUPABASE_URL, publishableKey(), {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
  Deno.serve(
    withErrorReporting(
      'fn:assistant-proxy',
      createHandler({
        apiKey: Deno.env.get('SOVA_ANTHROPIC_API_KEY'),
        asCaller,
        asService: () => createClient(SUPABASE_URL, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } }),
      }),
      // Off, no key and provider outages are expected states, not bugs to report.
      { ignoreStatus: [503, 504] },
    ),
  );
}
