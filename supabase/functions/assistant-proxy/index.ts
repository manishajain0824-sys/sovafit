// assistant-proxy: the only path from the coach website to the model provider for the coach assistant (Sova).
//
// GET  -> { on: true, workspaceId } or { on: false } for the signed-in caller, so the website can show or hide the launcher. No model request.
// POST -> one model call for the conversation in the body; the browser runs the tool loop (read tools run in the
//         browser with the coach's own token, under row-level security) and sends the next turn back here.
//
// Switched off unless the secret SOVA_WORKSPACE_ALLOWLIST holds a plain comma-separated list of workspace ids (no
// wildcard; missing, empty or malformed = off for everyone), and the secret SOVA_ANTHROPIC_API_KEY is set. The
// caller's workspaces come from the database with the caller's own token (my_coach_workspaces(), which is empty
// unless the coach's session passed two-step), never from the request.
//
// The request to the provider is built entirely here (packages/shared/src/assistant): fixed model, fixed system prompt
// and tool list, output and size caps, a per-request spend bound. Nothing from the browser is passed through except
// the cleaned conversation turns. No request body, key or provider error text is logged or returned: only codes.

import Anthropic from '@anthropic-ai/sdk';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  ASSISTANT_LIMITS,
  assistantReply,
  assistantWorkspaceFor,
  buildAssistantRequest,
  parseAssistantWorkspaces,
  takeAssistantRateSlot,
  type AssistantRequestError,
} from '@caltracker/shared';
import { withErrorReporting } from '../_shared/report-error.ts';
import { publishableKey } from '../_shared/keys.ts';

const PROVIDER_URL = 'https://api.anthropic.com';
const TIMEOUT_MS = 60_000;
/** Model calls per user per minute (plan 3.15 G12: about 20). */
const PER_MINUTE = 20;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
};

export type HandlerDeps = {
  /** SOVA_WORKSPACE_ALLOWLIST: comma-separated workspace ids. Anything else is off for everyone. */
  workspaceAllowlist: string | undefined;
  /** SOVA_ANTHROPIC_API_KEY. */
  apiKey: string | undefined;
  /** SOVAFIT_ENV. In production the workspace list may hold two ids at most; more is off for everyone. */
  environment?: string | undefined;
  /** Model calls per user per minute. */
  perMinute?: number;
  /**
   * Calls per user in the last minute. In memory, so best effort: each running instance of the function counts on its
   * own, and a cold start forgets. The provider's own spend limit and the per-request caps still hold.
   */
  rateLog?: Map<string, number[]>;
  /** A database client acting as the caller (their token, publishable key: row-level security applies). */
  asCaller: (token: string) => SupabaseClient;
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

type Caller = { kind: 'ok'; userId: string; workspaces: string[] } | { kind: 'sign_in' } | { kind: 'error' };

async function caller(req: Request, deps: HandlerDeps): Promise<Caller> {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return { kind: 'sign_in' };
  const db = deps.asCaller(token);
  const { data: auth, error: authError } = await db.auth.getUser(token);
  if (authError || !auth.user) return { kind: 'sign_in' };
  const { data, error } = await db.rpc('my_coach_workspaces');
  if (error || !Array.isArray(data)) return { kind: 'error' };
  return { kind: 'ok', userId: auth.user.id, workspaces: data.filter((ws): ws is string => typeof ws === 'string') };
}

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
  const allowed = parseAssistantWorkspaces(deps.workspaceAllowlist, { production: deps.environment === 'production' });
  const rateLog = deps.rateLog ?? new Map<string, number[]>();
  const perMinute = deps.perMinute ?? PER_MINUTE;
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

    // Fails closed before any other work: no list (or no key) means off for everyone.
    const switchedOn = allowed.size > 0 && client !== null;
    if (req.method === 'GET') {
      if (!switchedOn) return json(200, { on: false });
      const who = await caller(req, deps);
      if (who.kind === 'sign_in') return fail(401, 'sign_in');
      // The website scopes every read tool and the send to this workspace.
      const workspaceId = who.kind === 'ok' ? assistantWorkspaceFor(allowed, who.workspaces) : null;
      return json(200, workspaceId ? { on: true, workspaceId } : { on: false });
    }
    if (allowed.size === 0) return fail(503, 'assistant_off');
    if (!client) return fail(503, 'assistant_unavailable');

    const length = Number(req.headers.get('content-length') ?? '0');
    if (length > ASSISTANT_LIMITS.maxRequestBytes) return fail(413, 'too_large');

    const who = await caller(req, deps);
    if (who.kind === 'sign_in') return fail(401, 'sign_in');
    if (who.kind === 'error') return fail(503, 'server_error');
    if (who.workspaces.length === 0) return fail(403, 'not_coach');
    if (!assistantWorkspaceFor(allowed, who.workspaces)) return fail(403, 'assistant_off');
    if (!takeAssistantRateSlot(rateLog, who.userId, (deps.now?.() ?? new Date()).getTime(), perMinute)) return fail(429, 'rate_limited');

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

    let response: unknown;
    try {
      // The body is typed by our own builder; the SDK's params type is wider than what we send.
      response = await client.messages.create(built.body as unknown as Anthropic.MessageCreateParamsNonStreaming);
    } catch (error) {
      return providerFailure(error);
    }
    const reply = assistantReply(response);
    if (!reply.ok) return fail(502, reply.code);
    return json(200, reply.reply);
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
        workspaceAllowlist: Deno.env.get('SOVA_WORKSPACE_ALLOWLIST'),
        apiKey: Deno.env.get('SOVA_ANTHROPIC_API_KEY'),
        environment: Deno.env.get('SOVAFIT_ENV'),
        asCaller,
      }),
      // Off, no key and provider outages are expected states, not bugs to report.
      { ignoreStatus: [503, 504] },
    ),
  );
}
