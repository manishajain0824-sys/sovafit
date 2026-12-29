import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { currentAgreements, errorSummary, stillToAgree, type AgreementKind, type AgreementSource, type Database } from '@caltracker/shared';
import { reportServerError } from '@/lib/analytics/server';
import { SET_PASSWORD_TEXTS, SIGNUP_TEXTS, parseShown, shownValue } from './agreement-texts';

// Recording who agreed to the Terms and the other texts, on the website. Everything here is behind one switch,
// app_config.join_consent_enabled (off as it ships). A failure never stops a coach from getting in, and never records
// something the person didn't see: at worst nothing is saved, and stillToAgree finds them later.

type Db = SupabaseClient<Database>;
/** Where an error report says it happened: the sign-up action, as its own reports do. */
const SIGNUP = 'action:marketing/signup';
type SetPasswordSource = Extract<AgreementSource, 'coach_invite' | 'existing_coach'>;

function logFailure(step: string, error: unknown) {
  // Never a person: only which step, and the database's own code.
  console.error(`[join-consent] ${step} failed: ${errorSummary(error)}`);
}

/** The switch. Off when it can't be read. */
export async function joinConsentOn(db: Db): Promise<boolean> {
  try {
    const { data, error } = await db.from('app_config').select('join_consent_enabled').limit(1).abortSignal(AbortSignal.timeout(1500)).maybeSingle();
    if (error) logFailure('read switch', error);
    return data?.join_consent_enabled === true;
  } catch (e) {
    logFailure('read switch', e);
    return false;
  }
}

/**
 * Whether /set-password asks this person to agree: the switch is on, they coach somewhere, and a text on the page isn't
 * recorded at today's version. A client can land there too (the website link of a password reset): never asked, never
 * recorded. Every read is of the person's own rows, so it works before two-step. Anything unreadable: don't ask.
 */
export async function asksOnSetPassword(db: Db, userId: string, texts: readonly AgreementKind[] = SET_PASSWORD_TEXTS): Promise<boolean> {
  if (!(await joinConsentOn(db))) return false;
  try {
    const signal = AbortSignal.timeout(3000);
    const [coach, saved] = await Promise.all([
      db.from('workspace_members').select('workspace_id').eq('user_id', userId).in('role', ['owner', 'staff']).limit(1).abortSignal(signal),
      db.from('user_agreements').select('kind, version').eq('user_id', userId).abortSignal(signal),
    ]);
    if (coach.error || saved.error) {
      logFailure('read agreements', coach.error ?? saved.error);
      return false;
    }
    return coach.data.length > 0 && stillToAgree(saved.data, texts).length > 0;
  } catch (e) {
    logFailure('read agreements', e);
    return false;
  }
}

/** Calls `save` once more if it fails (saving twice is safe). */
async function twice(step: string, save: () => PromiseLike<{ error: unknown }>): Promise<boolean> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const { error } = await save();
      if (!error) return true;
      logFailure(`${step} (try ${attempt})`, error);
    } catch (e) {
      logFailure(`${step} (try ${attempt})`, e);
    }
  }
  return false;
}

/**
 * Who agrees on /set-password: a coach we invited who is new, or one who already had an account and resets a password.
 * New: Supabase Auth says we invited them, and they have no coach_security row (setting a password or two-step makes
 * one), so call this before the row is made. Can't tell: existing_coach, which claims less.
 */
export async function setPasswordSource(db: Db, userId: string, invitedAt: string | undefined): Promise<SetPasswordSource> {
  if (!invitedAt) return 'existing_coach';
  try {
    const { data, error } = await db.from('coach_security').select('user_id').eq('user_id', userId).abortSignal(AbortSignal.timeout(1500)).maybeSingle();
    if (error) logFailure('read who is agreeing', error);
    return !error && data === null ? 'coach_invite' : 'existing_coach';
  } catch (e) {
    logFailure('read who is agreeing', e);
    return 'existing_coach';
  }
}

/**
 * After the password is set: saves what the page showed. `shown` is the form's own note of it (shownValue), so a page
 * without the sentence, or with an older text, saves nothing. Never throws: the new password stands either way.
 */
export async function saveSetPasswordAgreement(db: Db, userId: string, shown: unknown, source: SetPasswordSource): Promise<void> {
  if (shown !== shownValue(SET_PASSWORD_TEXTS) || !(await asksOnSetPassword(db, userId))) return;
  await twice('save on set-password', () =>
    db.rpc('save_my_agreements', { p_agreements: currentAgreements(SET_PASSWORD_TEXTS), p_source: source }).abortSignal(AbortSignal.timeout(3000)),
  );
}

/**
 * With the account a coach just signed up for (service role): exactly the versions the sign-up form showed, also when a
 * text changed since. `shown` is the form's own note of it. No usable note, or a version the database doesn't know:
 * nothing is saved and the sign-up goes on (true). False: a record that should have been saved couldn't be.
 */
export async function recordSignupAgreement(db: Db, userId: string, shown: unknown): Promise<boolean> {
  if (!(await joinConsentOn(db))) return true;
  const agreements = parseShown(shown, SIGNUP_TEXTS);
  if (!agreements) {
    console.error('[join-consent] sign-up: no usable note of the texts shown; nothing recorded');
    reportServerError({ code: 'signup_agreement_no_note', where: SIGNUP });
    return true;
  }
  const source: AgreementSource = 'coach_signup';
  let unknownVersion = false;
  const saved = await twice('save on sign-up', async () => {
    const { error } = await db
      .rpc('record_agreements_for', { p_user_id: userId, p_agreements: agreements, p_source: source })
      .abortSignal(AbortSignal.timeout(3000));
    unknownVersion = error?.hint === 'unknown_version';
    return { error: unknownVersion ? null : error };
  });
  if (unknownVersion) {
    console.error('[join-consent] sign-up: the form named a version the database doesn’t know; nothing recorded');
    reportServerError({ code: 'signup_agreement_unknown_version', where: SIGNUP });
  }
  return saved;
}
