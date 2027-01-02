import 'server-only';
import { siteServiceClient } from './service';
import { errorSummary } from '@caltracker/shared';
import { recordSignupAgreement } from '@/lib/join-consent';

// Coach self sign-up's calls to the database and Supabase Auth, as the service role
// (supabase/migrations/20261130300000_coach_signup.sql). Each returns a plain result and never throws, so the actions
// (app/marketing/signup/actions.ts) decide what the visitor reads. Nothing here logs an email or a name.

export type StartStatus = 'code' | 'exists' | 'trial_used' | 'closed' | 'limited' | 'busy' | 'unavailable';

function logFailure(step: string, error: unknown) {
  console.error(`[sign-up] ${step} failed: ${errorSummary(error)}`);
}

/** app_config.billing_enabled; false when it can't be read (fail closed). */
export async function billingEnabled(): Promise<boolean> {
  const db = siteServiceClient();
  if (!db) return false;
  try {
    const { data, error } = await db.from('app_config').select('billing_enabled').limit(1).abortSignal(AbortSignal.timeout(1500)).maybeSingle();
    if (error) {
      logFailure('read billing switch', error);
      return false;
    }
    return data?.billing_enabled === true;
  } catch (e) {
    logFailure('read billing switch', e);
    return false;
  }
}

export async function startSignupRow(a: {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  business: string;
  country: string | null;
  timezone: string | null;
  codeHash: string;
  visitor: string | null;
}): Promise<StartStatus> {
  const db = siteServiceClient();
  if (!db) return 'unavailable';
  try {
    const { data, error } = await db.rpc('signup_start', {
      p_id: a.id,
      p_email: a.email,
      p_first_name: a.firstName,
      p_last_name: a.lastName,
      p_business: a.business,
      p_country: a.country ?? '',
      p_timezone: a.timezone ?? '',
      p_code_hash: a.codeHash,
      p_visitor: a.visitor ?? '',
    });
    if (error) {
      if (error.code === '55000') return 'closed';
      if (error.code === 'PT429') return error.message === 'signup_busy' ? 'busy' : 'limited';
      logFailure('start', error);
      return 'unavailable';
    }
    return data === 'code' || data === 'exists' || data === 'trial_used' ? data : 'unavailable';
  } catch (e) {
    logFailure('start', e);
    return 'unavailable';
  }
}

export type CheckResult =
  | { ok: true; email: string; firstName: string; lastName: string; businessName: string }
  | { ok: false; reason: 'wrong' | 'expired' | 'closed' | 'unavailable' };

export async function checkSignupCode(id: string, codeHash: string): Promise<CheckResult> {
  const db = siteServiceClient();
  if (!db) return { ok: false, reason: 'unavailable' };
  try {
    const { data, error } = await db.rpc('signup_check_code', { p_id: id, p_code_hash: codeHash });
    if (error) {
      if (error.code === '55000') return { ok: false, reason: 'closed' };
      logFailure('check code', error);
      return { ok: false, reason: 'unavailable' };
    }
    const r = (data ?? {}) as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === 'string' ? v : '');
    if (r.ok === true && typeof r.email === 'string') {
      return { ok: true, email: r.email, firstName: text(r.first_name), lastName: text(r.last_name), businessName: text(r.business_name) };
    }
    return { ok: false, reason: r.reason === 'wrong' ? 'wrong' : 'expired' };
  } catch (e) {
    logFailure('check code', e);
    return { ok: false, reason: 'unavailable' };
  }
}

export type CreateAccountResult =
  | { ok: true; userId: string }
  | { ok: false; reason: 'exists' | 'weak_password' | 'not_undone' | 'unavailable' }
  /** accountStays: the account couldn't be removed again. The person reads the same answer; the action reports it. */
  | { ok: false; reason: 'under_18'; accountStays?: true };

/**
 * The account, with the email already confirmed: the code proved the inbox. Public sign-up stays off in Auth. The
 * optional date of birth goes on the profile (never in user_metadata, which every session token carries); the database
 * refuses under 18, and then the account is removed again. The same if saving the agreement fails.
 */
export async function createCoachAccount(a: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  /** The form's own note of the texts it showed (SHOWN_FIELD), as it came in. */
  agreementShown: unknown;
}): Promise<CreateAccountResult> {
  const db = siteServiceClient();
  if (!db) return { ok: false, reason: 'unavailable' };
  try {
    const { data, error } = await db.auth.admin.createUser({
      email: a.email,
      password: a.password,
      email_confirm: true,
      user_metadata: { first_name: a.firstName, last_name: a.lastName },
    });
    if (error || !data.user) {
      if (error?.code === 'email_exists' || error?.code === 'user_already_exists') return { ok: false, reason: 'exists' };
      if (error?.code === 'weak_password') return { ok: false, reason: 'weak_password' };
      logFailure('create account', error);
      return { ok: false, reason: 'unavailable' };
    }
    if (a.dateOfBirth) {
      const { error: dobError } = await db.from('profiles').update({ date_of_birth: a.dateOfBirth }).eq('id', data.user.id);
      if (dobError) {
        logFailure('date of birth', dobError);
        const undone = await deleteAccount(data.user.id);
        if (!undone) await markDobPending(data.user.id);
        if (dobError.hint === 'under_18') return { ok: false, reason: 'under_18', ...(undone ? {} : { accountStays: true as const }) };
        return { ok: false, reason: undone ? 'unavailable' : 'not_undone' };
      }
    }
    // The form said "By signing up you agree to …". If saving that fails, the account is undone. Four cases keep the
    // account without a record: the switch is off, the switch can't be read (that counts as off), the form sent no usable
    // note, or it named a version we don't know.
    if (!(await recordSignupAgreement(db, data.user.id, a.agreementShown))) {
      const undone = await deleteAccount(data.user.id);
      return { ok: false, reason: undone ? 'unavailable' : 'not_undone' };
    }
    return { ok: true, userId: data.user.id };
  } catch (e) {
    logFailure('create account', e);
    return { ok: false, reason: 'unavailable' };
  }
}

/** The account stays without its date of birth: the app then asks for it and can't be told "later" (accept-invite does the same). */
async function markDobPending(userId: string): Promise<void> {
  try {
    const { error } = (await siteServiceClient()?.auth.admin.updateUserById(userId, { app_metadata: { dob_pending: true } })) ?? {};
    if (error) logFailure(`mark account ${userId} without date of birth`, error);
  } catch (e) {
    logFailure(`mark account ${userId} without date of birth`, e);
  }
}

/**
 * Undoes createCoachAccount when a later step failed. True: the same email can try again. False: the account is still
 * there, so trying again would only say "already has an account"; send the coach to support instead.
 * Deleting an account erases every client invite to its email (20261110000100_deletion_ready.sql), so the account gives
 * the address up first; if it can't, nothing is deleted. The Edge Functions' twin: _shared/undo-new-account.ts.
 */
export async function deleteAccount(userId: string): Promise<boolean> {
  const auth = siteServiceClient()?.auth.admin;
  if (!auth) return false;
  try {
    const { error } = await auth.updateUserById(userId, { email: `undone-${userId}@join.invalid`, email_confirm: true });
    if (error) {
      logFailure(`release email of account ${userId}`, error);
      return false;
    }
  } catch (e) {
    logFailure(`release email of account ${userId}`, e);
    return false;
  }
  try {
    const { error } = await auth.deleteUser(userId);
    if (error) logFailure(`undo account ${userId}`, error);
  } catch (e) {
    logFailure(`undo account ${userId}`, e);
  }
  return true;
}

export type CompleteResult =
  | { ok: true; workspaceId: string; trialEndsAt: string }
  /** unavailable: the database answered with an error, so that call saved nothing. no_answer: it may still be running. */
  | { ok: false; reason: 'not_verified' | 'trial_used' | 'closed' | 'unavailable' | 'no_answer' };

/** A trial's end date for a workspace; a 30-day estimate if it can't be read (only used in the welcome email). */
async function trialEnd(workspaceId: string): Promise<string> {
  const billing = await siteServiceClient()?.from('workspace_billing').select('trial_ends_at').eq('workspace_id', workspaceId).maybeSingle();
  return billing?.data?.trial_ends_at ?? new Date(Date.now() + 30 * 86_400_000).toISOString();
}

export type FoundSignup =
  | { kind: 'done'; result: { ok: true; workspaceId: string; trialEndsAt: string } }
  /** Nothing committed so far. A call still running looks the same: the caller rules that out before undoing anything. */
  | { kind: 'none' }
  /** Couldn't ask: keep the account. */
  | { kind: 'unknown' };

/** When completeSignup's answer was lost: did it commit after all? (public.signup_result) */
export async function findCompletedSignup(id: string, userId: string): Promise<FoundSignup> {
  const db = siteServiceClient();
  if (!db) return { kind: 'unknown' };
  try {
    const { data, error } = await db.rpc('signup_result', { p_id: id, p_user_id: userId });
    if (error) {
      logFailure('look up sign-up', error);
      return { kind: 'unknown' };
    }
    if (typeof data !== 'string') return { kind: 'none' };
    return { kind: 'done', result: { ok: true, workspaceId: data, trialEndsAt: await trialEnd(data) } };
  } catch (e) {
    logFailure('look up sign-up', e);
    return { kind: 'unknown' };
  }
}

export async function completeSignup(id: string, userId: string): Promise<CompleteResult> {
  const db = siteServiceClient();
  if (!db) return { ok: false, reason: 'unavailable' };
  try {
    const { data, error, status } = await db.rpc('signup_complete', { p_id: id, p_user_id: userId });
    if (error || typeof data !== 'string') {
      if (error?.code === '55000') return { ok: false, reason: 'closed' };
      if (error?.code === '23505') return { ok: false, reason: 'trial_used' };
      if (error?.message === 'signup_not_verified') return { ok: false, reason: 'not_verified' };
      logFailure('complete', error);
      // Only a database error code (5 characters; the API's own are PGRST…) proves that the call ended.
      const answered = status > 0 && /^[0-9A-Z]{5}$/.test(error?.code ?? '');
      return { ok: false, reason: answered ? 'unavailable' : 'no_answer' };
    }
    return { ok: true, workspaceId: data, trialEndsAt: await trialEnd(data) };
  } catch (e) {
    logFailure('complete', e);
    return { ok: false, reason: 'no_answer' };
  }
}
