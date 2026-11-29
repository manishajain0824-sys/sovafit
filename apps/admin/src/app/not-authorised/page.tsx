import type { Metadata } from 'next';
import Link from 'next/link';
import { AuthShell, Button } from '@/components/ui';
import styles from '../auth.module.css';

export const metadata: Metadata = { title: 'Not authorised' };

/**
 * Three ways here: a signed-in admin whose role can't open a page (?reason=role, still signed in); someone who isn't an
 * admin, already signed out by the sign-in action; or a signed-in account that isn't (or is no longer) an admin
 * (?reason=account), who signs out with the button (POST /auth/denied, never a GET).
 */
export default async function NotAuthorisedPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams;
  if (reason === 'role') {
    return (
      <AuthShell title="Not authorised">
        <p className={styles.lead}>Your admin role can&apos;t open that page. Ask an owner if you need it.</p>
        <Link href="/overview">Back to Overview</Link>
      </AuthShell>
    );
  }
  if (reason === 'account') {
    return (
      <AuthShell title="Not authorised">
        <p className={styles.lead}>This site is for Sovafit staff.</p>
        <form action="/auth/denied" method="post">
          <Button type="submit" className={styles.submit}>Sign in with another account</Button>
        </form>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Not authorised">
      <p className={styles.lead}>This site is for Sovafit staff. You have been signed out.</p>
      <Link href="/sign-in">Sign in with another account</Link>
    </AuthShell>
  );
}
