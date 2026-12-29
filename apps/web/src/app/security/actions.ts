'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { authUnreachable, type ErrorCode } from '@caltracker/shared';
import { deviceLabel } from '@/lib/coach-security/device-label';
import { clearLookHints } from '@/lib/dark-refresh';
import { coachNextPath } from '@/lib/coach-security/next-path';
import { generateRecoveryCodes, hashRecoveryCode, normaliseRecoveryCode } from '@/lib/coach-security/recovery-codes';
import { sessionStepFor } from '@/lib/coach-security/rule';
import { freshStepExpiry, hasFreshProof, proofExpiry, recoveryPepper, sessionClaims, setFreshProof, setSessionStep, setTrustedDevice, vouch } from '@/lib/coach-security/server';
import * as store from '@/lib/coach-security/store';
import { codeForNewPassword, loadSecurityContext, type SecurityContext } from './context';

// Server actions of the two-step pages (SEC1 code step, SEC2 set-up) and the parts of the Profile card that add a
// method. They run before the session is secure, so each one checks the sign-in security verdict itself
// (loadSecurityContext: a signed-in coach, never a client) and only does what that verdict allows.

export type SecurityResult<T = object> = ({ ok: true } & T) | { ok: false; code: ErrorCode };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fail = (code: ErrorCode): { ok: false; code: ErrorCode } => ({ ok: false, code });

async function context(): Promise<SecurityContext> {
  const ctx = await loadSecurityContext();
  if (ctx.state.verdict.kind === 'stale') redirect('/security/signed-out');
  return ctx;
}

/**
 * May this session add a first method? Yes during the first set-up (nothing approved yet), right after a recovery code,
 * and from a secure session (Profile). A password-only session of a coach who already has a method may not: that is
 * exactly what an intruder with the password would try.
 */
async function mayAddMethod(ctx: SecurityContext): Promise<'setup' | 'recovery' | 'settings' | false> {
  const v = ctx.state.verdict;
  if (v.kind === 'recovery_setup') return 'recovery';
  if (v.kind === 'secure' || v.kind === 'save_codes') return 'settings';
  if (await isFirstSetup(ctx)) return emailProven(ctx) ? 'setup' : false;
  return false;
}

/** Nothing set up yet (a new coach, or after an admin reset): the first set-up. */
async function isFirstSetup(ctx: SecurityContext): Promise<boolean> {
  const v = ctx.state.verdict;
  if (v.kind !== 'not_secure' && v.kind !== 'method_check') return false;
  const m = await ctx.methods();
  return !m.passkey && !m.totp;
}

/** This session proved the account's email with a one-time code (required before the first set-up). */
function emailProven(ctx: SecurityContext): boolean {
  return sessionStepFor(ctx.state.facts) === 'email';
}

/**
 * Takes an attempt slot before Supabase is even asked (one atomic database statement, so parallel requests can't
 * race past the limit). Null = locked out: refuse.
 */
function takeSlot(ctx: SecurityContext): Promise<number | null> {
  return store.takeAttempt(ctx.claims.userId);
}

/** Supabase Auth gave no answer, so no code was checked: the slot goes back, and it isn't logged as a wrong code. */
async function unanswered(ctx: SecurityContext, slot: number): Promise<{ ok: false; code: ErrorCode }> {
  await store.giveBackAttempt(ctx.claims.userId, slot).catch(() => undefined);
  return fail('coach_gate_unavailable');
}

/** A wrong code: logged; the 5th in a row locks code entry for 15 minutes. */
async function wrong(ctx: SecurityContext, kind: 'code_failed' | 'recovery_failed', code: ErrorCode): Promise<{ ok: false; code: ErrorCode }> {
  const until = await store.noteFailure(ctx.claims.userId, kind);
  return fail(until ? 'two_step_locked' : code);
}

/** Fresh claims after a Supabase call changed the session (the code step makes it AAL2). */
async function freshClaims(ctx: SecurityContext) {
  const { data } = await ctx.supabase.auth.getClaims();
  return (data?.claims ? sessionClaims(data.claims) : null) ?? ctx.claims;
}

// ---- SEC1: the code step ----

export async function verifyCode(input: { code: string; trust: boolean; next?: string | null }): Promise<SecurityResult<{ next: string }>> {
  const ctx = await context();
  const next = coachNextPath(input.next);
  const v = ctx.state.verdict;
  // A secure AAL1 session (trusted device) on its way to a new password still needs the code: Supabase wants AAL2.
  const forPassword = codeForNewPassword(ctx, next);
  if (v.kind === 'secure' && !forPassword) return { ok: true, next };
  if (v.kind !== 'not_secure' && v.kind !== 'method_check' && !forPassword) return fail('permission_denied');
  const slot = await takeSlot(ctx);
  if (slot === null) return fail('two_step_locked');
  const code = typeof input.code === 'string' ? input.code.replace(/\s/g, '') : '';
  const factorId = ctx.row?.totp_factor_id;
  if (!/^\d{6}$/.test(code) || !factorId) return wrong(ctx, 'code_failed', 'two_step_code_wrong');

  // Only the authenticator CalTracker approved is ever asked, never another factor on the account.
  const verified = await ctx.supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (authUnreachable(verified.error)) return unanswered(ctx, slot);
  if (verified.error) return wrong(ctx, 'code_failed', 'two_step_code_wrong');
  await store.clearFailures(ctx.claims.userId);

  const checked = await store.checkMethods(ctx.claims.userId, { usedPasskey: false, usedCode: true, codeProven: true });
  if (!checked.ok) {
    await ctx.supabase.auth.signOut({ scope: 'local' });
    // The look paint hints belong to this coach (lib/dark-refresh.ts), as on every sign-out.
    clearLookHints(await cookies());
    return fail('two_step_method_removed');
  }
  const jar = await cookies();
  const claims = await freshClaims(ctx);
  await setSessionStep(jar, ctx.host, claims, 'checked');
  await setFreshProof(jar, ctx.host, claims);
  // Secure now (once the set-up is finished): tell the database too (database two-step).
  if (ctx.state.facts.codesSaved) await vouch(claims, 'totp', freshStepExpiry());
  if (input.trust === true) {
    const expires = await setTrustedDevice(jar, ctx.host, ctx.claims.userId, ctx.row?.device_epoch ?? 0);
    await store.addTrustedDevice(ctx.claims.userId, deviceLabel(ctx.userAgent), ctx.row?.device_epoch ?? 0, expires);
  }
  await store.recordSignIn(ctx.claims.userId, 'totp');
  return { ok: true, next };
}

/**
 * The step-up from Profile (adding a passkey or a new password while the authenticator app is on, removing a sign-in
 * method): the 6-digit code, checked here on the server with the same lock-out as the code step (5 tries, then 15
 * minutes). Never in the browser: a browser call to Supabase Auth has no per-account limit. Only the authenticator
 * CalTracker approved is asked. Makes this session AAL2 with a fresh code (Supabase updates the cookies).
 */
export async function stepUpCode(input: { code: string }): Promise<SecurityResult> {
  const ctx = await context();
  if (ctx.state.verdict.kind !== 'secure') return fail('permission_denied');
  const slot = await takeSlot(ctx);
  if (slot === null) return fail('two_step_locked');
  const code = typeof input?.code === 'string' ? input.code.replace(/\s/g, '') : '';
  const factorId = ctx.row?.totp_factor_id;
  if (!/^\d{6}$/.test(code) || !factorId) return wrong(ctx, 'code_failed', 'two_step_code_wrong');
  const verified = await ctx.supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (authUnreachable(verified.error)) return unanswered(ctx, slot);
  if (verified.error) return wrong(ctx, 'code_failed', 'two_step_code_wrong');
  await store.clearFailures(ctx.claims.userId);
  await setFreshProof(await cookies(), ctx.host, await freshClaims(ctx));
  return { ok: true };
}

/**
 * Changing how a secure session signs in from Profile (adding or removing a passkey or the authenticator, new recovery
 * codes) needs a fresh check: a code this server checked, or a passkey sign-in, in the last 10 minutes (the
 * fresh-proof cookie; never the JWT's amr time, which codes sent straight to Supabase Auth can move).
 */
async function freshForSettings(ctx: SecurityContext): Promise<boolean> {
  const jar = await cookies();
  return hasFreshProof((name) => jar.get(name)?.value, ctx.claims);
}

/** Profile asks before it starts adding a method or making codes, so nothing is half-done when the answer is no. */
export async function checkFreshProof(): Promise<SecurityResult> {
  const ctx = await context();
  if (ctx.state.verdict.kind !== 'secure') return fail('permission_denied');
  return (await freshForSettings(ctx)) ? { ok: true } : fail('two_step_fresh_needed');
}

/**
 * "Use a recovery code": spends it, removes the lost authenticator, ends every other session and trusted device (the
 * phone may be in someone else's hands), and sends the coach to set up a new method.
 */
export async function redeemRecoveryCode(input: { code: string }): Promise<SecurityResult> {
  const ctx = await context();
  if (ctx.state.verdict.kind !== 'not_secure') return fail('permission_denied');
  if ((await takeSlot(ctx)) === null) return fail('two_step_locked');
  const m = await ctx.methods();
  const code = typeof input.code === 'string' ? normaliseRecoveryCode(input.code) : null;
  if (!code || !(m.passkey || m.totp)) return wrong(ctx, 'recovery_failed', 'two_step_recovery_wrong');

  const hash = await hashRecoveryCode(recoveryPepper(), ctx.claims.userId, code);
  if (!(await store.consumeRecoveryCode(ctx.claims.userId, hash))) return wrong(ctx, 'recovery_failed', 'two_step_recovery_wrong');
  await store.clearFailures(ctx.claims.userId);

  await store.resetAfterRecoveryCode(ctx.claims.userId);
  await ctx.supabase.auth.signOut({ scope: 'others' });
  await store.bumpEpoch(ctx.claims.userId, ctx.claims.sessionId);
  await store.logEvent(ctx.claims.userId, 'recovery_used');
  await setSessionStep(await cookies(), ctx.host, ctx.claims, 'recovery');
  await store.recordSignIn(ctx.claims.userId, 'recovery');
  return { ok: true };
}

// ---- Before the first set-up: prove the email ----

/**
 * The first set-up (a new coach, or after an admin reset) starts with a one-time code to the account's email, so
 * someone who only has the password can't set two-step up before the coach does.
 */
export async function sendSetupEmailCode(): Promise<SecurityResult> {
  const ctx = await context();
  if (!(await isFirstSetup(ctx)) || !ctx.email) return fail('permission_denied');
  // At most 3 emails per 15 minutes, and none while code entry is locked.
  if (!(await store.takeEmailSend(ctx.claims.userId))) return fail('two_step_email_limit');
  const sent = await ctx.supabase.auth.signInWithOtp({ email: ctx.email, options: { shouldCreateUser: false } });
  return sent.error ? fail('two_step_email_failed') : { ok: true };
}

export async function verifySetupEmailCode(input: { code: string }): Promise<SecurityResult> {
  const ctx = await context();
  if (!(await isFirstSetup(ctx)) || !ctx.email) return fail('permission_denied');
  const slot = await takeSlot(ctx);
  if (slot === null) return fail('two_step_locked');
  const code = typeof input.code === 'string' ? input.code.replace(/\s/g, '') : '';
  if (!/^\d{6,10}$/.test(code)) return wrong(ctx, 'code_failed', 'two_step_code_wrong');
  // A new session for the same account, signed in by the email code; the set-up continues in it.
  const verified = await ctx.supabase.auth.verifyOtp({ email: ctx.email, token: code, type: 'email' });
  if (authUnreachable(verified.error)) return unanswered(ctx, slot);
  if (verified.error || !verified.data.session) return wrong(ctx, 'code_failed', 'two_step_code_wrong');
  await store.clearFailures(ctx.claims.userId);
  const claims = await freshClaims(ctx);
  if (claims.userId !== ctx.claims.userId) return fail('permission_denied');
  await setSessionStep(await cookies(), ctx.host, claims, 'email');
  return { ok: true };
}

// ---- SEC2 set-up, and adding a method from Profile ----

/** After the browser enrolled an authenticator and verified its first code (this session is now AAL2). */
export async function finishAuthenticatorSetup(input: { factorId: string }): Promise<SecurityResult> {
  const ctx = await context();
  const allowed = await mayAddMethod(ctx);
  if (!allowed) return fail('permission_denied');
  if (typeof input?.factorId !== 'string' || !UUID.test(input.factorId)) return fail('request_invalid');
  if (ctx.state.verdict.kind === 'secure' && !(await freshForSettings(ctx))) {
    // Enrolled in the browser but not approved: take it off the account again (never an approved or admin one).
    await store.removeNewAuthenticator(ctx.claims.userId, input.factorId).catch(() => undefined);
    return fail('two_step_fresh_needed');
  }
  const claims = await freshClaims(ctx);
  if (claims.aal !== 'aal2' || !claims.amr.some((e) => e.method === 'totp')) return fail('two_step_code_wrong');
  if (typeof input.factorId !== 'string') return fail('request_invalid');
  const factors = await store.verifiedAuthenticators(ctx.claims.userId);
  if (!factors.some((f) => f.id === input.factorId)) return fail('two_step_code_wrong');

  await store.approveAuthenticator(ctx.claims.userId, input.factorId);
  // Anything else unapproved on the account (an intruder's passkey or authenticator) goes now.
  await store.checkMethods(ctx.claims.userId, { usedPasskey: false, usedCode: false, codeProven: true });
  await setSessionStep(await cookies(), ctx.host, claims, 'verified');
  if (ctx.state.facts.codesSaved) await vouch(claims, 'verified', freshStepExpiry());
  if (allowed !== 'settings') await store.recordSignIn(ctx.claims.userId, 'setup');
  return { ok: true };
}

/** After the browser registered a passkey (Face ID / Touch ID): approve it under a device name. */
export async function finishPasskeySetup(input: { passkeyId: string }): Promise<SecurityResult> {
  const ctx = await context();
  const allowed = await mayAddMethod(ctx);
  if (!allowed) return fail('permission_denied');
  if (typeof input?.passkeyId !== 'string' || !UUID.test(input.passkeyId)) return fail('request_invalid');
  if (ctx.state.verdict.kind === 'secure' && !(await freshForSettings(ctx))) {
    // Registered in the browser but not approved: take it off the account again (never one already approved).
    await store.removeUnapprovedPasskey(ctx.claims.userId, input.passkeyId).catch(() => undefined);
    return fail('two_step_fresh_needed');
  }
  if (!(await store.approvePasskey(ctx.claims.userId, input.passkeyId, deviceLabel(ctx.userAgent)))) return fail('sign_in_passkey_failed');
  await store.checkMethods(ctx.claims.userId, { usedPasskey: false, usedCode: false, codeProven: true });
  await setSessionStep(await cookies(), ctx.host, ctx.claims, 'verified');
  if (ctx.state.facts.codesSaved) await vouch(ctx.claims, 'verified', freshStepExpiry());
  if (allowed !== 'settings') await store.recordSignIn(ctx.claims.userId, 'setup');
  return { ok: true };
}

/**
 * SEC2 step 3: ten new codes. Shown once; only hashes are kept. The first set-up finishes when the coach taps
 * "I saved them" (confirmRecoveryCodes). Allowed once a method is set up in this session, and from Profile.
 */
export async function createRecoveryCodes(): Promise<SecurityResult<{ codes: string[] }>> {
  const ctx = await context();
  const v = ctx.state.verdict;
  if (v.kind !== 'save_codes' && v.kind !== 'secure') return fail('permission_denied');
  if (v.kind === 'secure' && !(await freshForSettings(ctx))) return fail('two_step_fresh_needed');
  const codes = generateRecoveryCodes();
  const pepper = recoveryPepper();
  const hashes = await Promise.all(codes.map((c) => hashRecoveryCode(pepper, ctx.claims.userId, c)));
  await store.saveRecoveryCodes(ctx.claims.userId, hashes, v.kind === 'secure');
  return { ok: true, codes };
}

export async function confirmRecoveryCodes(input: { next?: string | null }): Promise<SecurityResult<{ next: string }>> {
  const ctx = await context();
  const v = ctx.state.verdict;
  const next = coachNextPath(input.next);
  if (v.kind === 'secure') return { ok: true, next };
  if (v.kind !== 'save_codes') return fail('permission_denied');
  if ((await store.recoveryCodesLeft(ctx.claims.userId)) === 0) return fail('two_step_setup_failed');
  await store.markCodesSaved(ctx.claims.userId);
  // The first set-up is finished: this session is secure, for the database too.
  await vouch(ctx.claims, 'setup', proofExpiry(ctx.state.facts, 'setup'));
  return { ok: true, next };
}
