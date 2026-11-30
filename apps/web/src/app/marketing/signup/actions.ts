'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SUPPORT_EMAIL, renderSignupCodeEmail, renderSignupNoticeEmail, renderWelcomeEmail } from '@caltracker/shared';
import { TURNSTILE_FIELD, hostnameOf, verifyTurnstile } from '@/lib/coach-security/turnstile';
import { PREVIEW_COOKIE, decideSite, siteEnv } from '@/lib/marketing/gate';
import { sendCoachEmail } from '@/lib/marketing/mailer';
import { visitorHash, visitorSalt } from '@/lib/marketing/quota';
import {
  coachOrigin,
  newSignupCode,
  parseSignup,
  parseSignupCode,
  passwordProblem,
  signupCodeHash,
  type SignupField,
} from '@/lib/marketing/signup';
import { billingEnabled, checkSignupCode, completeSignup, createCoachAccount, deleteAccount, startSignupRow } from '@/lib/marketing/signup-db';
import { reportServerError } from '@/lib/analytics/server';

// Coach self sign-up on sovafit.app/signup (billing spec §4 step 2), only while app_config.billing_enabled is true.
//   startSignup  details + Turnstile → database checks and limits → the code by email (or a notice when the email or
//                business is already known: the form answers the same, so it never reveals who has an account).
//   finishSignup code + the password the browser kept + Turnstile → code checked → account (email confirmed) →
//                workspace on a 30-day trial → welcome email → the coach site's sign-in, email filled in. Session cookies
//                are per host, so the coach signs in there, then does the two-step set-up as every coach does.
// The password is never stored or logged; it goes to Supabase Auth once, in finishSignup.

export type SignupState = {
  step: 'details' | 'code';
  signupId: string;
  email: string;
  message: string;
  field: SignupField | null;
  attempt: number;
};

const WHERE = 'action:marketing/signup';
const TRY_AGAIN = `Please try again in a minute, or email ${SUPPORT_EMAIL}.`;
const CLOSED = `Sign-up is not open yet. Email ${SUPPORT_EMAIL} and we’ll set up your account.`;

const text = (v: FormDataEntryValue | null): string => (typeof v === 'string' ? v : '');

function clientIp(h: Headers): string | null {
  return h.get('cf-connecting-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
}

/** Billing on, and the site open to this visitor (server actions can be posted to directly, past the page gate). */
async function signupOpen(h: Headers): Promise<boolean> {
  if (!(await billingEnabled())) return false;
  const previewCookie = (await cookies()).get(PREVIEW_COOKIE)?.value;
  const gate = decideSite({ hostname: hostnameOf(h.get('host')) ?? '', pathname: '/signup', search: new URLSearchParams(), previewCookie }, siteEnv());
  return gate.kind === 'render';
}

export async function startSignup(prev: SignupState, form: FormData): Promise<SignupState> {
  const attempt = prev.attempt + 1;
  const fail = (message: string, field: SignupField | null = null): SignupState => ({ ...prev, step: 'details', message, field, attempt });
  const h = await headers();
  if (!(await signupOpen(h))) return fail(CLOSED);

  const parsed = parseSignup(form);
  if (!parsed.ok) {
    // A bot filled the hidden field: looks like it worked, nothing happens.
    if (parsed.message === 'honeypot') return { step: 'code', signupId: crypto.randomUUID(), email: '', message: '', field: null, attempt };
    return fail(parsed.message, parsed.field);
  }
  const d = parsed.data;
  const hostname = hostnameOf(h.get('host'));
  const ip = clientIp(h);
  if (!(await verifyTurnstile(form.get(TURNSTILE_FIELD), ip, { hostname, action: 'sign_up' }))) {
    return fail('The security check did not pass. Wait for it to finish, then try again.');
  }

  const id = crypto.randomUUID();
  const code = newSignupCode();
  const salt = visitorSalt();
  const status = await startSignupRow({
    id,
    email: d.email,
    firstName: d.firstName,
    lastName: d.lastName,
    business: d.business,
    // Cloudflare's view of where the visitor is. Never the site's ?region= override: that is for looking, not paying.
    country: h.get('cf-ipcountry'),
    timezone: d.timezone,
    codeHash: await signupCodeHash(id, code),
    visitor: salt ? await visitorHash(ip, salt) : null,
  });
  if (status === 'closed') return fail(CLOSED);
  if (status === 'limited') return fail(`Too many sign-up attempts from here today. Try again tomorrow, or email ${SUPPORT_EMAIL}.`);
  if (status === 'busy') {
    reportServerError({ code: 'signup_busy', where: WHERE });
    return fail(`We’re getting a lot of sign-ups right now. Please email ${SUPPORT_EMAIL} and we’ll set you up.`);
  }
  if (status === 'unavailable') {
    reportServerError({ code: 'signup_failed', where: WHERE });
    return fail(`Sign-up isn’t working right now. ${TRY_AGAIN}`);
  }

  const signInUrl = `${coachOrigin(h.get('host'))}/sign-in`;
  const mail =
    status === 'code'
      ? renderSignupCodeEmail({ firstName: d.firstName, code })
      : renderSignupNoticeEmail({ firstName: d.firstName, reason: status, signInUrl });
  const sent = await sendCoachEmail({ to: d.email, ...mail });
  if (!sent) {
    reportServerError({ code: 'signup_mail_failed', where: WHERE });
    if (status === 'code') return fail(`We couldn’t send your code. ${TRY_AGAIN}`);
  }
  return { step: 'code', signupId: id, email: d.email, message: '', field: null, attempt };
}

export async function finishSignup(prev: SignupState, form: FormData): Promise<SignupState> {
  const attempt = prev.attempt + 1;
  const fail = (message: string, field: SignupField | null = null, step: SignupState['step'] = 'code'): SignupState => ({ ...prev, step, message, field, attempt });
  const h = await headers();
  if (!(await signupOpen(h))) return fail(CLOSED);

  const id = text(form.get('signupId'));
  const password = text(form.get('password'));
  const code = parseSignupCode(form.get('code'));
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('Something went wrong. Start again.', null, 'details');
  // The password was checked on the first step; a tampered one goes back there.
  const weak = passwordProblem(password);
  if (weak) return fail(weak, 'password', 'details');
  if (!code) return fail('Enter the 6-digit code from the email.', 'code');
  if (!(await verifyTurnstile(form.get(TURNSTILE_FIELD), clientIp(h), { hostname: hostnameOf(h.get('host')), action: 'sign_up_code' }))) {
    return fail('The security check did not pass. Wait for it to finish, then try again.');
  }

  const checked = await checkSignupCode(id, await signupCodeHash(id, code));
  if (!checked.ok) {
    if (checked.reason === 'closed') return fail(CLOSED);
    if (checked.reason === 'wrong') return fail('That code isn’t right. Check the email and try again.', 'code');
    if (checked.reason === 'expired') return fail('That code has expired or was tried too often. Go back and send a new code.', 'code');
    return fail(`Sign-up isn’t working right now. ${TRY_AGAIN}`);
  }

  const account = await createCoachAccount({ email: checked.email, password, firstName: checked.firstName, lastName: checked.lastName });
  if (!account.ok) {
    if (account.reason === 'exists') return fail('This email already has an account. Sign in instead.');
    if (account.reason === 'weak_password') return fail('Choose a longer or less common password.', 'password', 'details');
    reportServerError({ code: 'signup_account_failed', where: WHERE });
    return fail(`We couldn’t create your account. ${TRY_AGAIN}`);
  }
  const done = await completeSignup(id, account.userId);
  if (!done.ok) {
    await deleteAccount(account.userId);
    if (done.reason === 'trial_used') return fail(`This email or business already had a free trial. Email ${SUPPORT_EMAIL} and a person will help.`);
    if (done.reason === 'not_verified') return fail('That code has expired. Go back and send a new code.', 'code');
    if (done.reason === 'closed') return fail(CLOSED);
    reportServerError({ code: 'signup_complete_failed', where: WHERE });
    return fail(`We couldn’t create your account. ${TRY_AGAIN}`);
  }

  const origin = coachOrigin(h.get('host'));
  const welcomed = await sendCoachEmail({
    to: checked.email,
    ...renderWelcomeEmail({
      firstName: checked.firstName,
      workspaceName: checked.businessName,
      trialEndsAt: done.trialEndsAt,
      timeZone: text(form.get('timezone')) || null,
      signInUrl: `${origin}/sign-in`,
    }),
  });
  if (!welcomed) reportServerError({ code: 'signup_welcome_failed', where: WHERE });
  redirect(`${origin}/sign-in?${new URLSearchParams({ email: checked.email, welcome: '1' }).toString()}`);
}
