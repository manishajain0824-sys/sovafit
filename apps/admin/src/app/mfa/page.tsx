import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { authUnreachable } from '@caltracker/shared';
import { AuthShell, Button } from '@/components/ui';
import { MESSAGES } from '@/lib/admin-security/fresh';
import { sessionState } from '@/lib/admin-security/store';
import { createServerSupabase } from '@/lib/supabase/server';
import styles from '../auth.module.css';
import { TryAgain } from '../unavailable/try-again';
import { MfaForm } from './mfa-form';

export const metadata: Metadata = { title: 'Two-step sign-in' };

/**
 * After the password: set up two-step the first time (QR code), otherwise enter the 6-digit code. Also where an aal2
 * session lands that this server never checked a code for, and where a session ends after 12 hours.
 */
export default async function MfaPage({ searchParams }: { searchParams: Promise<{ ended?: string }> }) {
  const { ended } = await searchParams;
  const supabase = await createServerSupabase();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authUnreachable(authError)) return <TryAgain />;
  if (!auth.user) redirect('/sign-in');
  const me = await supabase.rpc('admin_me');
  if (me.error) throw new Error(`Could not check admin access: ${me.error.message}`);
  if (me.data.length === 0) redirect('/not-authorised?reason=account');

  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  if (authUnreachable(claimsError)) return <TryAgain />;
  const sessionId = typeof claims?.claims.session_id === 'string' ? claims.claims.session_id : null;
  const state = await sessionState(auth.user.id, sessionId);
  if (state === 'expired' || ended === '1') {
    return (
      <AuthShell title="Sign in again">
        <p className={styles.lead}>{MESSAGES.sessionEnded}</p>
        <form action="/auth/sign-out" method="post">
          <Button type="submit" className={styles.submit}>Sign in again</Button>
        </form>
      </AuthShell>
    );
  }
  const aal = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal.data?.currentLevel === 'aal2' && state === 'ok') redirect('/overview');

  const factors = await supabase.auth.mfa.listFactors();
  if (factors.error) throw new Error(`Could not load two-step: ${factors.error.message}`);
  const verified = factors.data.totp[0];

  return (
    <AuthShell title={verified ? 'Two-step sign-in' : 'Set up two-step sign-in'}>
      <MfaForm factorId={verified?.id ?? null} />
    </AuthShell>
  );
}
