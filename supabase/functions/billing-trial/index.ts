import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { renderTrialEndedEmail, renderTrialEndingEmail } from '@caltracker/shared';
import { createMailer, type Mailer } from '../send-invite/mailer.ts';
import { withErrorReporting } from '../_shared/report-error.ts';
import { secretKey } from '../_shared/keys.ts';

// The trial emails (billing spec §4 step 3, §8.4): "your trial ends soon" (3 days before) and "your trial has ended".
// Called hourly by pg_cron (public.billing_trial_dispatch, migration 20261130300100_billing_trial_jobs.sql) with the
// x-billing-secret header (BILLING_TRIAL_SECRET). The database picks what is due and claims each email once; it
// returns nothing while app_config.billing_enabled is false, so nothing is sent then. A failed send is unclaimed and
// retried on the next run.
//
// POST {} -> 200 { sent, failed }   401 bad secret   405 not POST   500 database error

export interface HandlerDeps {
  supabaseAdmin: SupabaseClient;
  /** The shared secret the cron job sends. Empty: every call is refused. */
  cronSecret: string;
  mailer: Mailer;
  /** The coach site, for the Subscription link. */
  coachSiteUrl: string;
}

type Due = { workspace_id: string; kind: string; about: string; email: string; first_name: string; timezone: string | null };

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

export function createHandler({ supabaseAdmin: admin, cronSecret, mailer, coachSiteUrl }: HandlerDeps) {
  const subscriptionUrl = `${coachSiteUrl.replace(/\/+$/, '')}/subscription`;
  return async (req: Request): Promise<Response> => {
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const secret = req.headers.get('x-billing-secret');
    if (!cronSecret || secret === null || !(await sameSecret(secret, cronSecret))) return json({ error: 'Unauthorized' }, 401);

    const { data, error } = await admin.rpc('claim_trial_emails');
    if (error) {
      console.error('billing-trial: claim failed', error.message);
      return json({ error: 'retry' }, 500);
    }
    let sent = 0;
    let failed = 0;
    for (const row of (data ?? []) as Due[]) {
      const mail =
        row.kind === 'trial_ending'
          ? renderTrialEndingEmail({ firstName: row.first_name, trialEndsAt: row.about, timeZone: row.timezone, subscriptionUrl })
          : renderTrialEndedEmail({ firstName: row.first_name, subscriptionUrl });
      try {
        await mailer.send({ to: row.email, ...mail });
        sent++;
      } catch (err) {
        failed++;
        // Never the address: only which kind failed.
        console.error(`billing-trial: ${row.kind} email failed`, err instanceof Error ? err.message : String(err));
        const { error: undoError } = await admin.rpc('unclaim_trial_email', { p_workspace: row.workspace_id, p_kind: row.kind, p_about: row.about });
        if (undoError) console.error('billing-trial: unclaim failed', undoError.message);
      }
    }
    return json({ sent, failed });
  };
}

if (import.meta.main) {
  const env = Deno.env;
  const mailerEnv = {
    get: (key: string) => (key === 'INVITE_FROM_EMAIL' ? (env.get('NOTICE_FROM_EMAIL') ?? 'Sovafit <hello@sovafit.app>') : env.get(key)),
  };
  Deno.serve(
    withErrorReporting(
      'fn:billing-trial',
      createHandler({
        supabaseAdmin: createClient(env.get('SUPABASE_URL')!, secretKey(env), { auth: { persistSession: false, autoRefreshToken: false } }),
        cronSecret: env.get('BILLING_TRIAL_SECRET') ?? '',
        mailer: createMailer(mailerEnv),
        coachSiteUrl: env.get('PUBLIC_SITE_URL') ?? 'https://coach.sovafit.app',
      }),
    ),
  );
}
