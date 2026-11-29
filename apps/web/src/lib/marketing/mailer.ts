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
