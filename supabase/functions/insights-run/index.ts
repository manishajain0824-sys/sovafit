import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { addDays } from '@caltracker/shared';
import { withErrorReporting } from '../_shared/report-error.ts';
import { secretKey } from '../_shared/keys.ts';
import { NIGHTLY_DAYS, draftFor, draftWeekStart, evaluateClient, type ClientInputs, type ClientMeta, type DraftItem, type InsightItem } from './evaluate.ts';

// insights-run (A1/I1 plan PR 5, migration 20261219100000_i1_insights.sql): the coach-only insights and the weekly
// check-in draft. Called only by pg_cron through public.insights_dispatch, once per workspace, with the
// x-insights-secret header (INSIGHTS_RUN_SECRET); verify_jwt is off (supabase/config.toml), no user input.
//   { job: 'nightly', workspace_id }  02:33 UTC: run the switched-on rules for each client, save through
//                                     upsert_client_insights (dedupe, bell lines and the on/off checks are in the DB).
//   { job: 'draft', workspace_id }    Sunday 18:00 coach time: save each client's weekly draft through
//                                     save_weekly_drafts. Nothing is ever sent from here.
// Reads with insights_clients / insights_inputs (service role, which never leaves this function). Health data (weight,
// sleep, intake) is never logged: errors carry only the step and the database message.
//
// POST -> 200 { clients, items, result }   400 bad body   401 bad secret   405 not POST   500 database error

export interface HandlerDeps {
  /** Service-role client. Lives only in this Edge Function. */
  supabaseAdmin: SupabaseClient;
  /** The shared secret the cron job sends. Empty: every call is refused. */
  cronSecret: string;
  /** Clients per insights_inputs call (the database allows at most 25). */
  chunk?: number;
}

type ClientsResult = { workspace_id: string; zone: string; coach_today: string; clients: ClientMeta[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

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

class DbError extends Error {}

export function createHandler({ supabaseAdmin: admin, cronSecret, chunk = 25 }: HandlerDeps) {
  const rpc = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await admin.rpc(name, args);
    if (error) throw new DbError(`${name}: ${error.message}`);
    return data as T;
  };

  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const secret = req.headers.get('x-insights-secret');
    if (!cronSecret || secret === null || !(await sameSecret(secret, cronSecret))) return json({ error: 'Unauthorized' }, 401);

    let body: { job?: unknown; workspace_id?: unknown };
    try {
      body = (await req.json()) as typeof body;
    } catch {
      return json({ error: 'Bad body' }, 400);
    }
    const job = body.job;
    const ws = body.workspace_id;
    if ((job !== 'nightly' && job !== 'draft') || typeof ws !== 'string' || !UUID.test(ws)) return json({ error: 'Bad body' }, 400);

    try {
      const meta = await rpc<ClientsResult>('insights_clients', { p_workspace_id: ws, p_job: job });
      const clients = meta.clients ?? [];
      if (clients.length === 0) return json({ clients: 0, items: 0, result: null });

      const todays = clients.map((c) => c.today).sort();
      const to = job === 'nightly' ? (todays.at(-1) as string) : addDays(draftWeekStart(meta.coach_today), 6);
      const from = job === 'nightly' ? addDays(todays[0] as string, -NIGHTLY_DAYS) : addDays(draftWeekStart(meta.coach_today), -14);

      const insights: InsightItem[] = [];
      const drafts: DraftItem[] = [];
      for (let i = 0; i < clients.length; i += chunk) {
        const part = clients.slice(i, i + chunk);
        const inputs = await rpc<ClientInputs[]>('insights_inputs', {
          p_workspace_id: ws,
          p_client_ids: part.map((c) => c.client_id),
          p_from: from,
          p_to: to,
        });
        const byId = new Map(inputs.map((x) => [x.client_id, x]));
        for (const c of part) {
          const input = byId.get(c.client_id);
          if (!input) continue;
          try {
            if (job === 'nightly') insights.push(...evaluateClient(c, input));
            else drafts.push(draftFor(c, input, draftWeekStart(meta.coach_today)));
          } catch (err) {
            // One client's odd data never stops the others; no client data in the log.
            console.error(`insights-run: ${job} failed for one client`, err instanceof Error ? err.name : 'error');
          }
        }
      }

      const result =
        job === 'nightly'
          ? insights.length > 0
            ? await rpc<unknown>('upsert_client_insights', { p_workspace_id: ws, p_items: insights })
            : null
          : drafts.length > 0
            ? await rpc<unknown>('save_weekly_drafts', { p_workspace_id: ws, p_items: drafts })
            : null;
      return json({ clients: clients.length, items: job === 'nightly' ? insights.length : drafts.length, result });
    } catch (err) {
      if (err instanceof DbError) {
        console.error('insights-run: database error', err.message);
        return json({ error: 'retry' }, 500);
      }
      throw err;
    }
  };
}

if (import.meta.main) {
  const env = Deno.env;
  Deno.serve(
    withErrorReporting(
      'fn:insights-run',
      createHandler({
        supabaseAdmin: createClient(env.get('SUPABASE_URL')!, secretKey(env), { auth: { persistSession: false, autoRefreshToken: false } }),
        cronSecret: env.get('INSIGHTS_RUN_SECRET') ?? '',
      }),
    ),
  );
}
