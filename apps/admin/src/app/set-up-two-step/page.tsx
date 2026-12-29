import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { authUnreachable } from '@caltracker/shared';
import { AuthShell, Button } from '@/components/ui';
import { MESSAGES } from '@/lib/admin-security/fresh';
import { createServerSupabase } from '@/lib/supabase/server';
import { turnstileSiteKey } from '@/lib/turnstile';
import { SignInForm } from '../sign-in/sign-in-form';
import styles from '../auth.module.css';
import { TryAgain } from '../unavailable/try-again';
import { SetupForm } from './setup-form';

export const metadata: Metadata = { title: 'Set up two-step' };

/**
 * Not linked from anywhere: an owner sends this address to someone they are about to make an admin. Sign in, set up an
 * authenticator, be signed out. No admin access comes from it.
 */
export default async function SetUpTwoStepPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const { done } = await searchParams;
  const supabase = await createServerSupabase();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authUnreachable(authError)) return <TryAgain />;
  if (!auth.user && done === '1') {
    return (
      <AuthShell title="Set up two-step sign-in">
        <p className={styles.lead}>Two-step is set up and you have been signed out. Ask an owner to add you as an admin.</p>
      </AuthShell>
    );
  }
  if (!auth.user) {
    return (
      <AuthShell title="Set up two-step sign-in">
        <p className={styles.lead}>Sign in with your Sovafit account. This gives no admin access: an owner adds that afterwards.</p>
        <SignInForm siteKey={turnstileSiteKey()} purpose="two-step-setup" />
      </AuthShell>
    );
  }
  const me = await supabase.rpc('admin_me');
  if (me.error) throw new Error(`Could not check admin access: ${me.error.message}`);
  if (me.data.length > 0) redirect('/mfa');

  const factors = await supabase.auth.mfa.listFactors();
  if (factors.error) throw new Error(`Could not load two-step: ${factors.error.message}`);
  return (
    <AuthShell title="Set up two-step sign-in">
      {factors.data.totp.length > 0 ? <p className={styles.lead}>{MESSAGES.alreadySetUp} Ask an owner to add you.</p> : <SetupForm />}
      <form action="/auth/denied" method="post">
        <Button type="submit" className={styles.submit}>Sign out</Button>
      </form>
    </AuthShell>
  );
}
