import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { authUnreachable, type Database } from '@caltracker/shared';
import { MESSAGES, normaliseCode } from './fresh';
import * as store from './store';

// Checking an admin's authenticator code, always on this server (never in the browser, where a call to Supabase Auth
// has no per-account limit): an attempt slot first, then Supabase, then the result is counted.

export type CodeResult = { ok: true } | { ok: false; error: string };

/**
 * Checks `code` against the admin's authenticator (`factorId` for a brand-new one being set up, else their verified
 * one). On success the session is aal2 with a fresh code (Supabase updates the session cookies of `supabase`).
 */
export async function checkAdminCode(
  supabase: SupabaseClient<Database>,
  userId: string,
  code: unknown,
  factorId?: unknown,
): Promise<CodeResult> {
  const slot = await store.takeAttempt(userId);
  if (slot === null) return { ok: false, error: MESSAGES.locked };
  // Supabase Auth gave no answer, so no code was checked: the slot goes back.
  const unanswered = async (): Promise<CodeResult> => {
    await store.giveBackAttempt(userId, slot).catch(() => undefined);
    return { ok: false, error: MESSAGES.unreachable };
  };
  const wrong = async (): Promise<CodeResult> => ({ ok: false, error: (await store.noteFailure(userId)) ? MESSAGES.locked : MESSAGES.codeWrong });
  const digits = normaliseCode(code);
  if (!digits) return wrong();

  const factors = await supabase.auth.mfa.listFactors();
  if (authUnreachable(factors.error)) return unanswered();
  if (factors.error) throw new Error(`admin-security: list factors: ${factors.error.message}`);
  const totps = factors.data.all.filter((f) => f.factor_type === 'totp');
  const [verifiedFactor, extra] = totps.filter((f) => f.status === 'verified');
  // Admins have exactly one. A second could be someone else's, so none is trusted until it is removed.
  if (extra) return { ok: false, error: MESSAGES.extraFactor };
  // A new authenticator's first code (`factorId`) only while the account has no verified one: otherwise someone with
  // the password could enrol their own and use its code instead of the admin's.
  const factor = verifiedFactor ?? (typeof factorId === 'string' && factorId ? totps.find((f) => f.id === factorId && f.status === 'unverified') : undefined);
  if (!factor) return wrong();

  const verified = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: digits });
  if (authUnreachable(verified.error)) return unanswered();
  if (verified.error) return wrong();
  await store.clearFailures(userId);
  return { ok: true };
}

export type FreshResult = { ok: true } | { ok: false; error: string; needsCode: true };

/**
 * Owner actions: a code this server checked in this session in the last 10 minutes (admin_secure_sessions.code_at, not
 * the token's amr time, which a code sent straight to Supabase Auth would move). With `code`, checks it first (same
 * lock-out) and records it. The database checks the same thing again (private.admin_require_fresh).
 */
export async function ensureFreshCode(supabase: SupabaseClient<Database>, userId: string, code: unknown): Promise<FreshResult> {
  const { data } = await supabase.auth.getClaims();
  const sessionId = typeof data?.claims.session_id === 'string' ? data.claims.session_id : null;
  if (await store.codeFresh(userId, sessionId)) return { ok: true };
  if (code === undefined || code === null || code === '') return { ok: false, error: MESSAGES.freshNeeded, needsCode: true };
  const checked = await checkAdminCode(supabase, userId, code);
  if (!checked.ok) return { ok: false, error: checked.error, needsCode: true };
  if (!sessionId || !(await store.recordCode(userId, sessionId))) return { ok: false, error: MESSAGES.sessionEnded, needsCode: true };
  return { ok: true };
}
