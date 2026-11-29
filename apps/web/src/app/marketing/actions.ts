'use server';

import { cookies, headers } from 'next/headers';
import { SUPPORT_EMAIL } from '@caltracker/shared';
import { TURNSTILE_FIELD, hostnameOf, verifyTurnstile } from '@/lib/coach-security/turnstile';
import { PREVIEW_COOKIE, decideSite, siteEnv } from '@/lib/marketing/gate';
import { sendToSupport } from '@/lib/marketing/mailer';
import { giveBackSiteFormQuota, takeSiteFormQuota } from '@/lib/marketing/quota';
import { reportServerError } from '@/lib/analytics/server';
import { regionFor } from '@/lib/marketing/region';
import { SITE_FORM_ACTION, parseSiteForm, siteFormEmail, type SiteFormField, type SiteFormKind } from '@/lib/marketing/site-form';

export type SiteFormState = { status: 'idle' | 'sent' | 'error'; message: string; field: SiteFormField | null; attempt: number };

const KINDS: readonly SiteFormKind[] = ['access', 'contact', 'gym'];

function clientIp(h: Headers): string | null {
  return h.get('cf-connecting-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
}

/** Where server errors from these forms are reported (PostHog, codes only, no personal data). */
const WHERE = 'action:marketing/site-form';

const TRY_EMAIL =`Try again in a minute, or email ${SUPPORT_EMAIL}.`;

/**
 * The three public-site forms (request access, contact, gym plans). Order: the site must be open to this visitor (a
 * hidden site takes no posts), the fields must be valid, Turnstile must pass, the quota must allow it; then one email
 * to support with the visitor's address as Reply-To. Nothing is stored.
 */
export async function submitSiteForm(prev: SiteFormState, formData: FormData): Promise<SiteFormState> {
  const attempt = prev.attempt + 1;
  const kindValue = formData.get('kind');
  const kind = KINDS.find((k) => k === kindValue);
  const fail = (message: string, field: SiteFormField | null = null): SiteFormState => ({ status: 'error', message, field, attempt });
  if (!kind) return fail(`Something went wrong. ${TRY_EMAIL}`);

  const h = await headers();
  const hostname = hostnameOf(h.get('host'));
  // Server actions skip the proxy's page gate when posted straight to the action id, so check it here too.
  const previewCookie = (await cookies()).get(PREVIEW_COOKIE)?.value;
  const gate = decideSite({ hostname: hostname ?? '', pathname: '/contact', search: new URLSearchParams(), previewCookie }, siteEnv());
  if (gate.kind !== 'render') return fail(`This form is not open yet. Email ${SUPPORT_EMAIL}.`);

  const parsed = parseSiteForm(kind, formData);
  if (!parsed.ok) {
    // A bot filled the hidden field: answer like a success and send nothing.
    if (parsed.message === 'honeypot') return { status: 'sent', message: sentMessage(kind), field: null, attempt };
    return fail(parsed.message, parsed.field);
  }

  const ip = clientIp(h);
  const human = await verifyTurnstile(formData.get(TURNSTILE_FIELD), ip, { hostname, action: SITE_FORM_ACTION[kind] });
  if (!human) return fail('The security check did not pass. Wait for it to finish, then send again.');

  const { result: quota, ticket } = await takeSiteFormQuota(kind, ip, parsed.data.email);
  if (quota === 'limited') return fail(`Too many messages from here today. Email ${SUPPORT_EMAIL} instead.`);
  if (quota === 'busy') {
    // A site-wide daily total ran out: someone may be flooding the forms. Reported so it is noticed.
    console.warn(`[site form] daily total used up (${kind === 'access' ? 'request access' : 'contact and gym plans'})`);
    reportServerError({ code: 'site_form_busy', where: WHERE });
    return fail(`We’re getting a lot of messages right now. Please email ${SUPPORT_EMAIL}.`);
  }
  if (quota === 'unavailable') {
    reportServerError({ code: 'site_quota_failed', where: WHERE });
    if (process.env.NODE_ENV === 'production') return fail(`Sending is not working right now. ${TRY_EMAIL}`);
  }

  const region = regionFor(h.get('cf-ipcountry'), null);
  const mail = siteFormEmail(parsed.data, { region, when: new Date() });
  const sent = await sendToSupport({ ...mail, replyTo: parsed.data.email });
  if (!sent) {
    // Not sent, so not counted.
    if (ticket) await giveBackSiteFormQuota(ticket);
    reportServerError({ code: 'site_mail_failed', where: WHERE });
    return fail(`Sending is not working right now. ${TRY_EMAIL}`);
  }
  return { status: 'sent', message: sentMessage(kind), field: null, attempt };
}

function sentMessage(kind: SiteFormKind): string {
  if (kind === 'gym') return 'Thanks. We will email you when gym plans open.';
  if (kind === 'contact') return 'Message sent. A person replies, usually within one working day.';
  return 'Request sent. We will email you within one working day to set up your account.';
}
