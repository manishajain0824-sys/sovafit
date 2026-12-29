import { cookies } from 'next/headers';
import { LegalLinks } from '@/components/legal-links';
import { AfterSignOut } from '@/components/sign-out/after-sign-out';
import { AuthShell, ErrorText } from '@/components/ui';
import { turnstileSiteKey } from '@/lib/coach-security/turnstile';
import { ENDED_SESSION_COOKIE, endedSession } from '@/lib/ended-session';
import { SignInForm } from './sign-in-form';
import styles from './sign-in.module.css';

/** The server ended the session itself (`link` is only an old link; none is a session that ran out). */
const SESSION_ENDED = new Set(['signed-out', 'method-removed', 'two-step-again', 'passkeys-off']);

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string; welcome?: string }> }) {
  const { error, next, welcome } = await searchParams;
  // From self sign-up (sovafit.app/signup): the account was just created on the public site, whose session cookies
  // don't reach this host, so the coach signs in here once, then sets up two-step sign-in.
  const isNew = welcome === '1';
  const ended = error && SESSION_ENDED.has(error) ? endedSession((await cookies()).get(ENDED_SESSION_COOKIE)?.value) : null;
  return (
    <AuthShell title="Sign in" note={isNew ? 'Welcome to Sovafit!' : 'Welcome back, coach!'} footer={<LegalLinks className={styles.legal} />}>
      <AfterSignOut ended={ended} />
      {isNew ? (
        <p role="status" className={styles.notice}>
          Your account is ready. Sign in with your email and the password you just chose, then set up two-step sign-in.
        </p>
      ) : null}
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
        <p role="status" className={styles.notice}>Sign in with your password, then enter the code from the authenticator app you set up for Sovafit. If you no longer have it, use a recovery code.</p>
      ) : null}
      {error === 'passkeys-off' ? (
        <p role="status" className={styles.notice}>Passkey sign-in isn’t available right now. Sign in with your email and password.</p>
      ) : null}
      <SignInForm siteKey={turnstileSiteKey()} next={typeof next === 'string' ? next : ''} />
    </AuthShell>
  );
}
