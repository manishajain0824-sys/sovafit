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
// per workspace a day, a global day ceiling and $100 a month for everyone; it also refuses a coach without access. Over
// a limit, or if that check errors or is missing, no model call is made (fails closed). The website gets which limit it
// was, and how many uses the coach has left today (`quota`).
//
// Money: the count also reserves the most this call can cost. Afterwards, one of three things, never two:
//   the provider answered (usable or not): the real cost from its token counts replaces the reserve (assistant_settle_call);
//   it refused with an error status, so it charged nothing: the use and the reserve go back (assistant_refund_call);
//   a timeout or a dropped connection: it may have charged, so both stay. The SDK never retries, for the same reason.
//
// Each answered call's token counts go to assistant_call_log (assistant_log_call): numbers only, no text, coach or client.

import Anthropic from '@anthropic-ai/sdk';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ASSISTANT_LIMITS, assistantCallUsage, assistantReply, buildAssistantRequest, type AssistantRequestError } from '@caltracker/shared';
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
  /** A service-role client, used only to count, settle or give back a call or read the count, for a caller already checked. */
  asService: () => SupabaseClient;
  fetch?: typeof globalThis.fetch;
  now?: () => Date;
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

/** The coach's count today. `reached` names the limit that stops the next call, or null. */
type Reached = 'coach_day' | 'workspace_day' | 'global_day';
/** 'paused' is the monthly money stop. Coaches are never told about it, so no reply names it or says when it ends. */
type Quota = { limit: number; left: number; reached: Reached | 'paused' | null; resetsAt: string | null };
const REACHED: readonly unknown[] = ['coach_day', 'workspace_day', 'global_day'] satisfies Reached[];

function quotaOf(raw: unknown): Quota | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const q = raw as Record<string, unknown>;
  if (typeof q.limit !== 'number' || typeof q.left !== 'number' || typeof q.resets_at !== 'string') return undefined;
  if (q.reached === 'global_month') return { limit: q.limit, left: q.left, reached: 'paused', resetsAt: null };
  const reached = REACHED.includes(q.reached) ? (q.reached as Reached) : null;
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

/** Counts one model call in the database and reserves its worst-case cost. Anything but 'ok' refuses it, an error or a missing function too. */
async function startCall(db: SupabaseClient, workspaceId: string, coachId: string, worstCaseMicroUsd: number): Promise<{ refused: Response } | { callId: string; quota?: Quota }> {
  const { data, error } = await db.rpc('assistant_start_call', { p_workspace: workspaceId, p_coach: coachId, p_reserve_micro_usd: worstCaseMicroUsd });
  if (error) {
    console.error(`assistant-proxy: limit check failed ${typeof error.code === 'string' ? error.code : ''}`);
    return { refused: fail(503, 'server_error') };
  }
  const answer = (data ?? {}) as { result?: unknown; call_id?: unknown; quota?: unknown };
  const quota = quotaOf(answer.quota);
  if (answer.result === 'ok' && typeof answer.call_id === 'string') return { callId: answer.call_id, quota };
  // Access removed between the check and the count.
  if (answer.result === 'no_access') return { refused: fail(403, 'assistant_off') };
  if (answer.result === 'monthly_limit') return { refused: json(503, { error: 'assistant_paused', quota }) };
  if (typeof answer.result === 'string' && LIMIT_CODES.includes(answer.result)) return { refused: json(429, { error: answer.result, quota }) };
  return { refused: fail(503, 'server_error') };
}

/**
 * Settles a call, gives it back or logs what it used. If settling or refunding fails, the use and the reserve simply
 * stay (the safe side for the monthly stop); a failed log is one call missing. The coach's answer is the same.
 */
async function closeCall(db: SupabaseClient, fn: 'assistant_settle_call' | 'assistant_refund_call' | 'assistant_log_call', args: Record<string, unknown>): Promise<void> {
  try {
    const { error } = await db.rpc(fn, args);
    if (error) console.error(`assistant-proxy: ${fn} failed ${typeof error.code === 'string' ? error.code : ''}`);
  } catch {
    console.error(`assistant-proxy: ${fn} failed`);
  }
}

/** Only an error status from the provider means it charged nothing. After a timeout or a dropped connection it may have. */
const notCharged = (error: unknown) => error instanceof Anthropic.APIError && typeof error.status === 'number' && error.status >= 400;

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
        maxRetries: 0, // a retry after a timeout could be charged twice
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

    // A client who switched the assistant off: nothing about them leaves, from any part of the conversation as it came
    // in. The website shortens old questions, so it also names every client the chat has read (`clients`, never sent on).
    const gate = await clientSwitch(who.db, workspaceId, [built.received, built.notesFor ?? [], (raw as { clients?: unknown }).clients ?? []]);
    if (gate !== 'ok') return gate === 'client_off' ? fail(403, 'client_off') : fail(503, 'server_error');

    const service = deps.asService();
    const call = await startCall(service, workspaceId, who.userId, built.worstCaseMicroUsd);
    if ('refused' in call) return call.refused;

    let response: unknown;
    try {
      // The body is typed by our own builder; the SDK's params type is wider than what we send.
      response = await client.messages.create(built.body as unknown as Anthropic.MessageCreateParamsNonStreaming);
    } catch (error) {
      if (notCharged(error)) await closeCall(service, 'assistant_refund_call', { p_call: call.callId });
      return providerFailure(error);
    }
    // Charged, whether or not the answer can be used. Token counts we can't read keep the reserve.
    const used = assistantCallUsage(response);
    if (used) {
      await Promise.all([
        closeCall(service, 'assistant_settle_call', { p_call: call.callId, p_micro_usd: used.microUsd }),
        closeCall(service, 'assistant_log_call', {
          p_question: built.questionId,
          p_call_no: built.callNumber,
          p_stop: used.stop,
          p_input: used.input,
          p_cache_read: used.cacheRead,
          p_cache_write: used.cacheWrite,
          p_output: used.output,
          p_micro_usd: used.microUsd,
        }),
      ]);
    }
    const reply = assistantReply(response);
    if (!reply.ok || reply.reply.content.length === 0) return fail(502, 'bad_model_output');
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
