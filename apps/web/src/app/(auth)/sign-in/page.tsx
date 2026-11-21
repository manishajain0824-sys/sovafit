import { LegalLinks } from '@/components/legal-links';
import { AuthShell, ErrorText } from '@/components/ui';
import { turnstileSiteKey } from '@/lib/coach-security/turnstile';
import { SignInForm } from './sign-in-form';
import styles from './sign-in.module.css';

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  return (
    <AuthShell title="Sign in" note="Welcome back, coach!">
      {error === 'link' ? (
        <ErrorText code="otp_expired" className={styles.notice}>
          That link has expired or was already used. Use &quot;Forgot password?&quot; below to get a new link, or sign in if you already have a password.
        </ErrorText>
      ) : null}
      {error === 'signed-out' ? (
        <p role="status" className={styles.notice}>You were signed out on every device. Sign in again to continue.</p>
      ) : null}
      {error === 'method-removed' ? <ErrorText code="two_step_method_removed" className={styles.notice} /> : null}
      {error === 'two-step-again' ? (
        <p role="status" className={styles.notice}>Sign in with your password, then enter the code from the authenticator app you set up for CalTracker. If you no longer have it, use a recovery code.</p>
      ) : null}
      {error === 'passkeys-off' ? (
        <p role="status" className={styles.notice}>Passkey sign-in isn’t available right now. Sign in with your email and password.</p>
      ) : null}
      <SignInForm siteKey={turnstileSiteKey()} next={typeof next === 'string' ? next : ''} />
      <LegalLinks className={styles.legal} />
    </AuthShell>
  );
}
