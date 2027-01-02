'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SUPPORT_EMAIL, UNDER_18_MESSAGE, renderSignupCodeEmail, renderSignupNoticeEmail, renderWelcomeEmail } from '@caltracker/shared';
import { TURNSTILE_FIELD, hostnameOf, verifyTurnstile } from '@/lib/coach-security/turnstile';
import { SHOWN_FIELD } from '@/lib/agreement-texts';
import { PREVIEW_COOKIE, decideSite, siteEnv } from '@/lib/marketing/gate';
import { sendCoachEmail } from '@/lib/marketing/mailer';
import { visitorHash, visitorSalt } from '@/lib/marketing/quota';
import {
  coachOrigin,
  newSignupCode,
  parseCoachBirthDate,
  parseSignup,
  parseSignupCode,
  passwordProblem,
  signupCodeHash,
  signupPepper,
  type SignupField,
} from '@/lib/marketing/signup';
import {
  billingEnabled,
  checkSignupCode,
  completeSignup,
  createCoachAccount,
  deleteAccount,
  findCompletedSignup,
  startSignupRow,
} from '@/lib/marketing/signup-db';
import { reportServerError } from '@/lib/analytics/server';

// Coach self sign-up on sovafit.app/signup (billing spec §4 step 2), only while app_config.billing_enabled is true.
//   startSignup  details + Turnstile → database checks and limits → the code by email (or a notice when the email
//                already has an account or had a trial). The form and the code step answer the same either way (the
//                database keeps a decoy row), so they never reveal who has an account.
//   finishSignup code + the password the browser kept + Turnstile → code checked → account (email confirmed) →
//                workspace on a 30-day trial → welcome email → the coach site's sign-in. Session cookies are per host,
//                so the coach signs in there, then does the two-step set-up as every coach does.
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
/** The account exists without its workspace: trying again can't work, so never suggest it. */
const UNFINISHED = `We couldn’t finish creating your account. Email ${SUPPORT_EMAIL} and a person will sort it out.`;
const CLOSED = `Sign-up is not open yet. Email ${SUPPORT_EMAIL} and we’ll set up your account.`;

const text = (v: FormDataEntryValue | null): string => (typeof v === 'string' ? v : '');

/** Development only: a fixed pepper when none is set (local and e2e). */
const DEV_PEPPER = 'development-only-signup-pepper';

/**
 * The visitor salt (SITE_FORM_IP_SALT) and the code pepper (signupPepper). In production both are required (null:
 * refuse); in development a missing salt skips the per-visitor limits and the pepper falls back to a fixed one.
 */
function signupKeys(): { salt: string | null; pepper: string } | null {
  const production = process.env.NODE_ENV === 'production';
  const salt = visitorSalt();
  const pepper = signupPepper() ?? (production ? null : DEV_PEPPER);
  if (!pepper || (production && !salt)) return null;
  return { salt, pepper };
}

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

  const keys = signupKeys();
  if (!keys) {
    // Fail closed, like the site forms: without them the limits or the code hashes would be weak.
    reportServerError({ code: 'signup_misconfigured', where: WHERE });
    return fail(`Sign-up isn’t working right now. ${TRY_AGAIN}`);
  }
  const id = crypto.randomUUID();
  const code = newSignupCode();
  const status = await startSignupRow({
    id,
    email: d.email,
    firstName: d.firstName,
    lastName: d.lastName,
    business: d.business,
    // Cloudflare's view of where the visitor is. Never the site's ?region= override: that is for looking, not paying.
    country: h.get('cf-ipcountry'),
    timezone: d.timezone,
    codeHash: await signupCodeHash(id, code, keys.pepper),
    visitor: keys.salt ? await visitorHash(ip, keys.salt) : null,
  });
  if (status === 'closed') return fail(CLOSED);
  if (status === 'limited') return fail(`Too many sign-up attempts from here today. Try again tomorrow, or email ${SUPPORT_EMAIL}.`);
  if (status === 'busy') {
    // The day's 60 codes are used up: someone may be flooding sign-up. Reported so it is noticed.
    console.warn('[sign-up] the daily total of sign-up codes is used up');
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
      ? renderSignupCodeEmail({ code })
      : renderSignupNoticeEmail({ reason: status, signInUrl });
  const sent = await sendCoachEmail({ to: d.email, ...mail });
  if (!sent) {
    reportServerError({ code: 'signup_mail_failed', where: WHERE });
    // The same answer whichever email it was (code or notice), so a failed send reveals nothing.
    return fail(`We couldn’t send your code. ${TRY_AGAIN}`);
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
  // The age gate (8 Dec 2026), checked again: the box and the optional date of birth come back with the code.
  const dob = parseCoachBirthDate(form.get('dob'));
  if (!dob.ok) return fail(dob.message, 'dob', 'details');
  if (form.get('adult') !== 'on') return fail('Tick the box to confirm you’re 18 or older.', 'adult', 'details');
  if (!code) return fail('Enter the 6-digit code from the email.', 'code');
  if (!(await verifyTurnstile(form.get(TURNSTILE_FIELD), clientIp(h), { hostname: hostnameOf(h.get('host')), action: 'sign_up_code' }))) {
    return fail('The security check did not pass. Wait for it to finish, then try again.');
  }

  const keys = signupKeys();
  if (!keys) {
    reportServerError({ code: 'signup_misconfigured', where: WHERE });
    return fail(`Sign-up isn’t working right now. ${TRY_AGAIN}`);
  }
  const checked = await checkSignupCode(id, await signupCodeHash(id, code, keys.pepper));
  if (!checked.ok) {
    if (checked.reason === 'closed') return fail(CLOSED);
    if (checked.reason === 'wrong') return fail('That code isn’t right. Check the email and try again.', 'code');
    if (checked.reason === 'expired') return fail('That code has expired or was tried too often. Go back and send a new code.', 'code');
    return fail(`Sign-up isn’t working right now. ${TRY_AGAIN}`);
  }

  const account = await createCoachAccount({
    email: checked.email,
    password,
    firstName: checked.firstName,
    lastName: checked.lastName,
    dateOfBirth: dob.date,
    agreementShown: form.get(SHOWN_FIELD),
  });
  if (!account.ok) {
    if (account.reason === 'under_18') {
      if (account.accountStays) reportServerError({ code: 'signup_undo_failed', where: WHERE });
      return fail(UNDER_18_MESSAGE, 'dob', 'details');
    }
    if (account.reason === 'exists') return fail('This email already has an account. Sign in instead.');
    if (account.reason === 'weak_password') return fail('Choose a longer or less common password.', 'password', 'details');
    if (account.reason === 'not_undone') {
      reportServerError({ code: 'signup_undo_failed', where: WHERE });
      return fail(UNFINISHED);
    }
    reportServerError({ code: 'signup_account_failed', where: WHERE });
    return fail(`We couldn’t create your account. ${TRY_AGAIN}`);
  }
  let done = await completeSignup(id, account.userId);
  // No answer: the call may still be running. Asking again waits for it (signup_complete locks the sign-up's row), so
  // the look-up below sees how it ended. Only these two refusals come from behind that lock; after anything else the
  // first call may still be going.
  const lost = !done.ok && done.reason === 'no_answer';
  if (lost) done = await completeSignup(id, account.userId);
  const settled = !lost || (!done.ok && (done.reason === 'not_verified' || done.reason === 'trial_used'));
  // The answer may have been lost after the database committed: never undo an account that has its workspace.
  if (!done.ok && (lost || done.reason === 'unavailable')) {
    const found = await findCompletedSignup(id, account.userId);
    if (found.kind === 'done') done = found.result;
    else if (found.kind === 'unknown' || !settled) {
      // Can't tell whether it committed: keep the account (deleting could orphan a real workspace). Admins follow up.
      console.error('[sign-up] completion unknown; account kept for an admin to check');
      reportServerError({ code: 'signup_complete_unknown', where: WHERE });
      return fail(UNFINISHED);
    }
  }
  if (!done.ok) {
    const undone = await deleteAccount(account.userId);
    if (!undone) reportServerError({ code: 'signup_undo_failed', where: WHERE });
    if (done.reason === 'trial_used') return fail(`This email already had a free trial. Email ${SUPPORT_EMAIL} and a person will help.`);
    if (!undone) return fail(UNFINISHED);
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
  // No email in the address (it would sit in the browser history and logs); the coach types it once.
  redirect(`${origin}/sign-in?welcome=1`);
}
