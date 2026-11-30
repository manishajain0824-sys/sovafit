import 'server-only';
import { SUPPORT_EMAIL } from '@caltracker/shared';

// Sends a public-site form to support through Resend (the same account the invite emails use). Worker secrets:
//   RESEND_API_KEY         the Resend API key (the one already set for the Edge Functions works)
//   SITE_FORM_FROM_EMAIL   optional; a sender on a Resend-verified domain. Default below (sovafit.app is verified for
//                          the invite emails).
// Without a key a development server only logs that it would send; a production build refuses (fail closed).

export const DEFAULT_FROM = 'Sovafit website <invites@sovafit.app>';

export type MailEnv = { apiKey: string | undefined; from: string; production: boolean };

export function mailEnv(env: Record<string, string | undefined> = process.env): MailEnv {
  return { apiKey: env.RESEND_API_KEY || undefined, from: env.SITE_FORM_FROM_EMAIL || DEFAULT_FROM, production: env.NODE_ENV === 'production' };
}

/** Coach sign-up emails (code, notice, welcome) come from hello@, like the other emails coaches and clients get. */
export const COACH_FROM = 'Sovafit <hello@sovafit.app>';

export type CoachMailEnv = MailEnv & {
  /** Development only, without a Resend key: local Supabase's Mailpit (its HTTP send API), so the code can be read. */
  catcherUrl: string | undefined;
};

export function coachMailEnv(env: Record<string, string | undefined> = process.env): CoachMailEnv {
  return {
    apiKey: env.RESEND_API_KEY || undefined,
    from: env.SIGNUP_FROM_EMAIL || COACH_FROM,
    production: env.NODE_ENV === 'production',
    catcherUrl: env.MAIL_CATCHER_URL || undefined,
  };
}

function isLoopbackUrl(url: string): boolean {
  try {
    const h = new URL(url).hostname;
    return h === '127.0.0.1' || h === 'localhost';
  } catch {
    return false;
  }
}

/** One email to a coach (sign-up). True when Resend (or, in development, Mailpit) took it. Never logs the content. */
export async function sendCoachEmail(
  mail: { to: string; subject: string; html: string; text: string },
  env: CoachMailEnv = coachMailEnv(),
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    if (env.apiKey) {
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env.from, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) console.error(`[sign-up] Resend refused the email: HTTP ${res.status}`);
      return res.ok;
    }
    // A production build may use a catcher only on this machine (the CI e2e run): a real server can't reach loopback,
    // so production without a Resend key still fails closed.
    if (env.production && !(env.catcherUrl && isLoopbackUrl(env.catcherUrl))) return false;
    if (!env.catcherUrl) {
      console.info(`[sign-up] RESEND_API_KEY and MAIL_CATCHER_URL not set; would email: ${mail.subject}`);
      return true;
    }
    const res = await fetchImpl(`${env.catcherUrl.replace(/\/+$/, '')}/api/v1/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ From: { Email: 'hello@sovafit.app', Name: 'Sovafit' }, To: [{ Email: mail.to }], Subject: mail.subject, Text: mail.text, HTML: mail.html }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok;
  } catch (e) {
    console.error(`[sign-up] the email could not be sent: ${e instanceof Error ? e.name : 'Error'}`);
    return false;
  }
}

export async function sendToSupport(
  mail: { subject: string; text: string; replyTo: string },
  env: MailEnv = mailEnv(),
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!env.apiKey) {
    if (env.production) return false;
    console.info(`[site form] RESEND_API_KEY not set; would email ${SUPPORT_EMAIL}: ${mail.subject}`);
    return true;
  }
  try {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.from, to: [SUPPORT_EMAIL], reply_to: mail.replyTo, subject: mail.subject, text: mail.text }),
      signal: AbortSignal.timeout(10_000),
    });
    // Logged without the message or addresses (the Worker's logs): only that Resend refused, and its status.
    if (!res.ok) console.error(`[site form] Resend refused the email: HTTP ${res.status}`);
    return res.ok;
  } catch (e) {
    console.error(`[site form] Resend could not be reached: ${e instanceof Error ? e.name : 'Error'}`);
    return false;
  }
}
