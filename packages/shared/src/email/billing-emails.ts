// Emails for coach self sign-up and the trial (billing spec §8.4): the sign-up code, the "no code for you" notice,
// welcome, trial ending soon, trial ended. Plain, like the other Sovafit emails, under the owl logo. Pure, so the
// website (code, notice, welcome) and the billing-trial Edge Function (ending, ended) share them.

import { TRIAL_CLIENT_LIMIT, TRIAL_DAYS, PRICE_TIERS } from '../billing/price-book';
import { emailLayout } from './brand';

export type RenderedEmail = { subject: string; html: string; text: string };

const FREE_LIMIT = PRICE_TIERS.find((t) => t.code === 'free')?.clientLimit ?? 5;

const escapeHtml = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

/** "1 January 2027", in the coach's time zone (UTC when unknown). */
function longDate(iso: string, timeZone: string | null | undefined): string {
  const d = new Date(iso);
  const fmt = (tz: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: tz }).format(d);
  try {
    return fmt(timeZone || 'UTC');
  } catch {
    return fmt('UTC');
  }
}

type Para = string | { link: string; label: string };

function render(subject: string, firstName: string, paras: Para[]): RenderedEmail {
  const name = firstName.trim();
  const greeting = name ? `Hi ${name},` : 'Hi,';
  const textParas = paras.map((p) => (typeof p === 'string' ? p : `${p.label}: ${p.link}`));
  const text = ['Sovafit', '', greeting, '', ...textParas.flatMap((l) => [l, '']), '— Sovafit'].join('\n');
  const htmlParas = paras.map((p) =>
    typeof p === 'string'
      ? `<p>${escapeHtml(p)}</p>`
      : `<p><a href="${escapeHtml(p.link)}" style="color:#0F3B2E;font-weight:bold;">${escapeHtml(p.label)}</a></p>`,
  );
  const html = emailLayout(`<p>${escapeHtml(greeting)}</p>\n${htmlParas.join('\n')}\n<p>— Sovafit</p>`);
  return { subject, html, text };
}

export function renderSignupCodeEmail(p: { firstName: string; code: string }): RenderedEmail {
  const r = render(`${p.code} is your Sovafit code`, p.firstName, [
    'Enter this code on the sign-up page to finish creating your Sovafit account:',
    p.code,
    'The code works for 15 minutes. If you didn’t ask for it, ignore this email: no account is made without it.',
  ]);
  // The code on its own line, large, in the HTML.
  return { ...r, html: r.html.replace(`<p>${p.code}</p>`, `<p style="font-size:28px;line-height:36px;font-weight:bold;letter-spacing:4px;">${p.code}</p>`) };
}

export type SignupNoticeReason = 'exists' | 'trial_used' | 'business_used';

/** Sent instead of a code, so the sign-up form never reveals whether an email or business is known. */
export function renderSignupNoticeEmail(p: { firstName: string; reason: SignupNoticeReason; signInUrl: string }): RenderedEmail {
  const signIn = { link: p.signInUrl, label: 'Sign in to Sovafit' };
  const help = 'If this wasn’t you, ignore this email. Questions: reply to support@sovafit.app.';
  if (p.reason === 'exists') {
    return render('You already have a Sovafit account', p.firstName, [
      'Someone, probably you, tried to sign up to Sovafit with this email address. It already has an account, so no new one was made.',
      signIn,
      'Forgot your password? Use “Forgot password?” on the sign-in page.',
      help,
    ]);
  }
  if (p.reason === 'trial_used') {
    return render('About your Sovafit sign-up', p.firstName, [
      'This email address already had a free trial of Sovafit, so we couldn’t start another one.',
      'If you’d like to keep coaching with Sovafit, sign in to your account, or reply to this email and a person will help.',
      signIn,
      help,
    ]);
  }
  return render('About your Sovafit sign-up', p.firstName, [
    'A Sovafit account already exists for a business with this name, so we couldn’t start a new free trial for it.',
    'If it’s your business, sign in to that account. If it’s a different business with the same name, reply to this email and a person will set you up.',
    signIn,
    help,
  ]);
}

export function renderWelcomeEmail(p: {
  firstName: string;
  workspaceName: string;
  trialEndsAt: string;
  timeZone: string | null;
  signInUrl: string;
}): RenderedEmail {
  return render('Welcome to Sovafit', p.firstName, [
    `Your Sovafit account for ${p.workspaceName.trim() || 'your coaching business'} is ready.`,
    `Your free trial runs for ${TRIAL_DAYS} days, until ${longDate(p.trialEndsAt, p.timeZone)}: every feature, up to ${TRIAL_CLIENT_LIMIT} clients, no card.`,
    `After that you stay on the Free plan with up to ${FREE_LIMIT} clients, unless you choose a paid plan. Nothing is deleted if you change plans.`,
    'First, set up two-step sign-in. Then build your first program and invite a client to the app.',
    { link: p.signInUrl, label: 'Open Sovafit' },
  ]);
}

export function renderTrialEndingEmail(p: { firstName: string; trialEndsAt: string; timeZone: string | null; subscriptionUrl: string }): RenderedEmail {
  return render('Your Sovafit trial ends soon', p.firstName, [
    `Your free trial ends on ${longDate(p.trialEndsAt, p.timeZone)}.`,
    `After that you move to the Free plan: up to ${FREE_LIMIT} clients. Choose a paid plan to keep more. Nothing is deleted either way.`,
    { link: p.subscriptionUrl, label: 'See your subscription' },
  ]);
}

export function renderTrialEndedEmail(p: { firstName: string; subscriptionUrl: string }): RenderedEmail {
  return render('Your Sovafit trial has ended', p.firstName, [
    `Your free trial has ended, and your account is now on the Free plan: up to ${FREE_LIMIT} clients.`,
    'Nothing is deleted. Choose a paid plan any time to coach more clients.',
    { link: p.subscriptionUrl, label: 'See your subscription' },
  ]);
}
