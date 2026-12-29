import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import { authUnreachable, type Database } from '@caltracker/shared';
import {
  hasSecondMethod,
  loadSecurityRow,
  readSecurityCookies,
  securityState,
  sessionClaims,
  type SecurityRow,
  type SecurityState,
  type SessionClaims,
} from '@/lib/coach-security/server';
import { createServerSupabase } from '@/lib/supabase/server';

// The two-step pages and their actions run BEFORE the session is secure, so they can't use requireCoach. This is their
// guard: a signed-in coach (owner or staff), with the verdict of the sign-in security rule. Clients go to /not-a-coach.

export type SecurityContext = {
  supabase: SupabaseClient<Database>;
  claims: SessionClaims;
  email: string;
  row: SecurityRow | null;
  state: SecurityState;
  host: string | null;
  userAgent: string | null;
  methods: () => Promise<{ passkey: boolean; totp: boolean }>;
};

async function load(): Promise<SecurityContext> {
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.getClaims();
  // Out of reach is not signed out: stay shut, with an error to retry (as requireCoach).
  if (authUnreachable(error)) throw new Error('Could not check the session: Supabase Auth did not answer');
  const claims = data?.claims ? sessionClaims(data.claims) : null;
  if (!claims) redirect('/sign-in');

  const [membership, row, jar, h] = await Promise.all([
    supabase.from('workspace_members').select('workspace_id').eq('user_id', claims.userId).in('role', ['owner', 'staff']).limit(1),
    loadSecurityRow(supabase, claims.userId),
    cookies(),
    headers(),
  ]);
  if (membership.error) throw new Error(`Could not load membership: ${membership.error.message}`);
  if (membership.data.length === 0) redirect('/not-a-coach');

  const securityCookies = await readSecurityCookies((name) => jar.get(name)?.value);
  const state = await securityState(supabase, claims, row, securityCookies);
  let methods: Promise<{ passkey: boolean; totp: boolean }> | null = null;
  return {
    supabase,
    claims,
    email: typeof data?.claims.email === 'string' ? data.claims.email : '',
    row,
    state,
    host: h.get('host'),
    userAgent: h.get('user-agent'),
    methods: () => (methods ??= hasSecondMethod(supabase, claims.userId, row)),
  };
}

/** For the pages (cached per request). Server actions call loadSecurityContext() fresh. */
export const securityContext = cache(load);
export const loadSecurityContext = load;

/**
 * A secure but AAL1 session (say a trusted device) that is setting a new password from a reset link: Supabase wants the
 * authenticator code (AAL2) first, so the code step must still ask for it instead of sending the coach straight back.
 */
export function codeForNewPassword(ctx: SecurityContext, next: string): boolean {
  return ctx.state.verdict.kind === 'secure' && ctx.claims.aal !== 'aal2' && next === '/set-password' && Boolean(ctx.row?.totp_factor_id);
}

/** Signed-out after a sign-out-everywhere or admin reset: the route handler does the actual sign-out. */
export function redirectIfStale(ctx: SecurityContext): void {
  if (ctx.state.verdict.kind === 'stale') redirect('/security/signed-out');
}
