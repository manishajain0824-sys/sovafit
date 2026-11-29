import type { TurnstileAction } from '@/lib/coach-security/turnstile-field';

// The public site's three forms, checked on the server before anything is sent. Each one becomes an email to
// support (app/marketing/actions.ts). Pure, so it is unit-tested.

export type SiteFormKind = 'access' | 'contact' | 'gym';

/** The Turnstile action per form, so a token from one form can't be spent on another. */
export const SITE_FORM_ACTION: Record<SiteFormKind, TurnstileAction> = { access: 'site_access', contact: 'site_contact', gym: 'site_gym' };

export const LIMITS = { name: 100, business: 120, email: 254, country: 80, message: 2000 } as const;

/** A hidden field people never see; a bot that fills every field fills this one too. */
export const HONEYPOT_FIELD = 'website';

export type SiteFormData = {
  kind: SiteFormKind;
  name: string;
  email: string;
  business: string;
  country: string;
  message: string;
};

export type SiteFormField = 'name' | 'email' | 'business' | 'message';
export type SiteFormResult = { ok: true; data: SiteFormData } | { ok: false; field: SiteFormField | null; message: string };

/** One line of text: control characters out, runs of spaces collapsed. */
function line(v: FormDataEntryValue | null): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex -- removing control characters is the point
  return v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** A message: keeps its line breaks, drops other control characters, at most two blank lines in a row. */
function text(v: FormDataEntryValue | null): string {
  if (typeof v !== 'string') return '';
  return v
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Deliberately simple: something@something.tld with no spaces. Resend refuses anything worse.
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/;

export function isEmail(v: string): boolean {
  return v.length <= LIMITS.email && EMAIL.test(v);
}

export function parseSiteForm(kind: SiteFormKind, form: FormData): SiteFormResult {
  // Looks like success to the bot; the action sends nothing.
  if (line(form.get(HONEYPOT_FIELD))) return { ok: false, field: null, message: 'honeypot' };
  const data: SiteFormData = {
    kind,
    name: line(form.get('name')),
    email: line(form.get('email')).toLowerCase(),
    business: line(form.get('business')),
    country: line(form.get('country')).slice(0, LIMITS.country),
    message: text(form.get('message')),
  };
  if (kind !== 'gym') {
    if (!data.name) return { ok: false, field: 'name', message: 'Enter your name.' };
    if (data.name.length > LIMITS.name) return { ok: false, field: 'name', message: `Keep your name under ${LIMITS.name} characters.` };
  }
  if (!data.email) return { ok: false, field: 'email', message: 'Enter your email address.' };
  if (!isEmail(data.email)) return { ok: false, field: 'email', message: 'Enter an email address like name@example.com.' };
  if (kind === 'access') {
    if (!data.business) return { ok: false, field: 'business', message: 'Enter your business name.' };
    if (data.business.length > LIMITS.business) return { ok: false, field: 'business', message: `Keep the business name under ${LIMITS.business} characters.` };
  }
  if (kind === 'contact' && !data.message) return { ok: false, field: 'message', message: 'Write a message.' };
  if (data.message.length > LIMITS.message) return { ok: false, field: 'message', message: `Keep the message under ${LIMITS.message} characters.` };
  if (kind === 'gym') return { ok: true, data: { ...data, name: '', business: '', message: '' } };
  if (kind === 'contact') return { ok: true, data: { ...data, business: '' } };
  return { ok: true, data };
}

const SUBJECT: Record<SiteFormKind, string> = {
  access: 'Trial request',
  contact: 'Website message',
  gym: 'Gym plans: notify me',
};

/**
 * The email to support: a "[Website]" subject that says what it is and who, and a plain-text body. Reply-To is the
 * address the visitor typed, which nobody has verified, so the body says so and shows it in full.
 */
export function siteFormEmail(d: SiteFormData, meta: { region: string; when: Date }): { subject: string; text: string } {
  const who = d.name || d.email;
  const subject = `[Website] ${SUBJECT[d.kind]}: ${who}${d.business ? ` (${d.business})` : ''}`.slice(0, 200);
  const rows: [string, string][] = [
    ['Form', SUBJECT[d.kind]],
    ['Name', d.name],
    ['Email (typed by the visitor, not verified)', d.email],
    ['Business', d.business],
    ['Country', d.country],
    ['Prices shown', meta.region === 'in' ? 'India (INR)' : 'USD'],
    ['Sent', meta.when.toISOString()],
  ];
  const head = rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
  const note = `Replying goes to ${d.email} (Reply-To). Check it is a real person before sharing anything about an account.`;
  return { subject, text: d.message ? `${head}\n\n${d.message}\n\n---\n${note}\n` : `${head}\n\n---\n${note}\n` };
}
