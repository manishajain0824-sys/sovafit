'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ErrorCode } from '@caltracker/shared';
import { deviceLabel } from '@/lib/coach-security/device-label';
import { coachNextPath } from '@/lib/coach-security/next-path';
import { generateRecoveryCodes, hashRecoveryCode, normaliseRecoveryCode } from '@/lib/coach-security/recovery-codes';
import { recoveryPepper, sessionClaims, setSessionStep, setTrustedDevice } from '@/lib/coach-security/server';
import * as store from '@/lib/coach-security/store';
import { loadSecurityContext, type SecurityContext } from './context';

// Server actions of the two-step pages (SEC1 code step, SEC2 set-up) and the parts of the Profile card that add a
// method. They run before the session is secure, so each one checks the sign-in security verdict itself
// (loadSecurityContext: a signed-in coach, never a client) and only does what that verdict allows.

export type SecurityResult<T = object> = ({ ok: true } & T) | { ok: false; code: ErrorCode };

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
  if (v.kind === 'not_secure' || v.kind === 'method_check') {
    const m = await ctx.methods();
    return m.passkey || m.totp ? false : 'setup';
  }
  return false;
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
  if (v.kind === 'secure') return { ok: true, next };
  if (v.kind !== 'not_secure' && v.kind !== 'method_check') return fail('permission_denied');
  const code = typeof input.code === 'string' ? input.code.replace(/\s/g, '') : '';
  const factorId = ctx.row?.totp_factor_id;
  if (!/^\d{6}$/.test(code) || !factorId) return fail('two_step_code_wrong');

  const verified = await ctx.supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (verified.error) return fail('two_step_code_wrong');

  const checked = await store.checkMethods(ctx.claims.userId);
  if (!checked.ok) {
    await ctx.supabase.auth.signOut({ scope: 'local' });
    return fail('two_step_method_removed');
  }
  const jar = await cookies();
  await setSessionStep(jar, ctx.host, await freshClaims(ctx), 'checked');
  if (input.trust === true) {
    const expires = await setTrustedDevice(jar, ctx.host, ctx.claims.userId, ctx.row?.device_epoch ?? 0);
    await store.addTrustedDevice(ctx.claims.userId, deviceLabel(ctx.userAgent), ctx.row?.device_epoch ?? 0, expires);
  }
  await store.recordSignIn(ctx.claims.userId, 'totp');
  return { ok: true, next };
}

/** "Use a recovery code": spends it, removes the lost authenticator, and sends the coach to set up a new method. */
export async function redeemRecoveryCode(input: { code: string }): Promise<SecurityResult> {
  const ctx = await context();
  if (ctx.state.verdict.kind !== 'not_secure') return fail('permission_denied');
  const m = await ctx.methods();
  const code = typeof input.code === 'string' ? normaliseRecoveryCode(input.code) : null;
  if (!code || !(m.passkey || m.totp)) return fail('two_step_recovery_wrong');

  const hash = await hashRecoveryCode(recoveryPepper(), ctx.claims.userId, code);
  if (!(await store.consumeRecoveryCode(ctx.claims.userId, hash))) return fail('two_step_recovery_wrong');

  await store.resetAfterRecoveryCode(ctx.claims.userId);
  await setSessionStep(await cookies(), ctx.host, ctx.claims, 'recovery');
  await store.recordSignIn(ctx.claims.userId, 'recovery');
  return { ok: true };
}

// ---- SEC2 set-up, and adding a method from Profile ----

/** After the browser enrolled an authenticator and verified its first code (this session is now AAL2). */
export async function finishAuthenticatorSetup(input: { factorId: string }): Promise<SecurityResult> {
  const ctx = await context();
  const allowed = await mayAddMethod(ctx);
  if (!allowed) return fail('permission_denied');
  const claims = await freshClaims(ctx);
  if (claims.aal !== 'aal2' || !claims.amr.some((e) => e.method === 'totp')) return fail('two_step_code_wrong');
  if (typeof input.factorId !== 'string') return fail('request_invalid');
  const factors = await store.verifiedAuthenticators(ctx.claims.userId);
  if (!factors.some((f) => f.id === input.factorId)) return fail('two_step_code_wrong');

  await store.approveAuthenticator(ctx.claims.userId, input.factorId);
  // Anything else unapproved on the account (an intruder's passkey or authenticator) goes now.
  await store.checkMethods(ctx.claims.userId);
  await setSessionStep(await cookies(), ctx.host, claims, 'verified');
  if (allowed !== 'settings') await store.recordSignIn(ctx.claims.userId, 'setup');
  return { ok: true };
}

/** After the browser registered a passkey (Face ID / Touch ID): approve it under a device name. */
export async function finishPasskeySetup(input: { passkeyId: string }): Promise<SecurityResult> {
  const ctx = await context();
  const allowed = await mayAddMethod(ctx);
  if (!allowed) return fail('permission_denied');
  if (typeof input.passkeyId !== 'string') return fail('request_invalid');
  if (!(await store.approvePasskey(ctx.claims.userId, input.passkeyId, deviceLabel(ctx.userAgent)))) return fail('sign_in_passkey_failed');
  await store.checkMethods(ctx.claims.userId);
  await setSessionStep(await cookies(), ctx.host, ctx.claims, 'verified');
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
  return { ok: true, next };
}
