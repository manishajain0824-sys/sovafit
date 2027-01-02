import { withErrorReporting } from '../_shared/report-error.ts';

// Emails support when the database raises a security or health alert (public.security_alert_dispatch, migration
// 20270102040000, every 10 minutes by pg_cron) with the x-health-alert-secret header (HEALTH_ALERT_SECRET). Only the
// fixed sentences below are sent, filled with counts and check names: nothing about a person.
//
// POST { alerts: [{ key, detail }] } -> 200   400 nothing known   401 bad secret   405 not POST   502 not sent

export interface AlertDeps {
  /** The shared secret the cron job sends. Empty: every call is refused. */
  secret: string;
  send: (message: { subject: string; text: string }) => Promise<void>;
}

const count = (v: unknown) => (Number.isInteger(v) ? String(v) : 'several');

const LINES: Record<string, (detail: Record<string, unknown>) => [string, string]> = {
  auth_email_limit: (d) => [
    'sign-in email limit',
    `${count(d.last_hour)} sign-in emails (password reset, invite, code) were requested in the last hour. The limit is 10 an hour for everyone, so password resets may be failing.`,
  ],
  coach_lockout: (d) => ['coach sign-in locked', `Coach sign-in lockouts since the last alert: ${count(d.count)}.`],
  health_fail: (d) => {
    const checks = (Array.isArray(d.checks) ? d.checks : []).filter((c) => typeof c === 'string' && /^[a-z0-9_]{1,40}$/.test(c));
    return ['health check failed', `The daily health check failed: ${checks.join(', ') || 'see the admin panel'}.`];
  },
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function sameSecret(given: string, expected: string): boolean {
  let diff = given.length ^ expected.length;
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i % (expected.length || 1));
  return diff === 0;
}

export function createHandler({ secret, send }: AlertDeps): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method !== 'POST') return json({ error: 'method' }, 405);
    if (!secret || !sameSecret(req.headers.get('x-health-alert-secret') ?? '', secret)) return json({ error: 'auth' }, 401);
    const body = (await req.json().catch(() => null)) as { alerts?: unknown } | null;
    const lines = (Array.isArray(body?.alerts) ? body.alerts : []).flatMap((a: { key?: unknown; detail?: unknown }) => {
      const line = typeof a?.key === 'string' && Object.hasOwn(LINES, a.key) ? LINES[a.key] : undefined;
      return line ? [line((a.detail ?? {}) as Record<string, unknown>)] : [];
    });
    if (lines.length === 0) return json({ error: 'nothing' }, 400);
    try {
      await send({ subject: `Sovafit alert: ${lines.map((l) => l[0]).join(', ')}`, text: lines.map((l) => l[1]).join('\n\n') });
    } catch (error) {
      console.error('health-alert: not sent', error instanceof Error ? error.message : String(error));
      return json({ error: 'send' }, 502);
    }
    return json({ sent: lines.length });
  };
}

if (import.meta.main) {
  const env = Deno.env;
  Deno.serve(
    withErrorReporting(
      'fn:health-alert',
      createHandler({
        secret: env.get('HEALTH_ALERT_SECRET') ?? '',
        send: async (message) => {
          const key = env.get('RESEND_API_KEY');
          if (!key) throw new Error('RESEND_API_KEY is missing');
          const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              from: env.get('INVITE_FROM_EMAIL') ?? 'Sovafit <invites@sovafit.app>',
              to: env.get('ALERT_EMAIL') ?? 'support@sovafit.app',
              ...message,
            }),
            signal: AbortSignal.timeout(15_000),
          });
          if (!res.ok) throw new Error(`Resend answered ${res.status}`);
        },
      }),
    ),
  );
}
