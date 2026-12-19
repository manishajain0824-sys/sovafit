import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { AuthShell } from '@/components/ui';
import { isMobileUserAgent, storeLinks } from '@/lib/invite-page';
import { resetLinks, resetTokenFrom } from '@/lib/reset-page';
import styles from '../../invite/[token]/invite.module.css';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Reset your Sovafit password',
  robots: { index: false, follow: false },
};

// Where a client's "Reset password" email lands when the Sovafit app did not open the link: no app installed, or a
// computer. It never spends the token: "Open in Sovafit" goes through the apex (a universal link), and the website's
// own set-password page (/auth/confirm) stays available for a client on a computer. Coaches never get this link: their
// email goes straight to /auth/confirm.
export default async function ClientResetPage({ searchParams }: { searchParams: Promise<{ token_hash?: string | string[] }> }) {
  const token = resetTokenFrom((await searchParams).token_hash);
  if (!token) {
    return (
      <AuthShell title="This link didn't work">
        <p className={styles.lead}>Open the Sovafit app and tap “Forgot password?” on the sign-in screen for a new link.</p>
      </AuthShell>
    );
  }
  const links = resetLinks(token);
  const computer = !isMobileUserAgent((await headers()).get('user-agent'));
  const stores = storeLinks(process.env.NEXT_PUBLIC_APP_STORE_URL || undefined, process.env.NEXT_PUBLIC_PLAY_STORE_URL || undefined);
  return (
    <AuthShell title="Set a new password">
      <p className={styles.lead}>{computer ? 'The quickest way is on your phone, in the Sovafit app.' : 'Open the Sovafit app to choose your new password.'}</p>
      <div className={styles.buttons}>
        <a className={styles.button} href={links.universal}>
          Open in Sovafit
        </a>
      </div>
      <p className={styles.lead}>
        App didn&apos;t open? <a href={links.fallback}>Try this link</a>.
      </p>
      {stores.length > 0 ? (
        <>
          <p className={styles.lead}>Don&apos;t have it yet? Install Sovafit, then tap the link in your email again.</p>
          <div className={styles.buttons}>
            {stores.map((store) => (
              <a key={store.label} className={styles.button} href={store.href}>
                {store.label}
              </a>
            ))}
          </div>
        </>
      ) : null}
      <p className={styles.lead}>
        On a computer? <a href={links.web}>Set your password here instead</a>, then sign in on your phone.
      </p>
    </AuthShell>
  );
}
