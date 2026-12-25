import { PASSWORD_MIN_LENGTH } from '@caltracker/shared';
import { AuthShell } from '@/components/ui';
import { asksOnSetPassword } from '@/lib/join-consent';
import { createServerSupabase } from '@/lib/supabase/server';
import { SetPasswordForm } from './set-password-form';
import styles from '../sign-in/sign-in.module.css';

/** Whether to show the agreement sentence. Anything that goes wrong: the page as it is without it. */
async function asks(): Promise<boolean> {
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  return data?.claims.sub ? asksOnSetPassword(supabase, data.claims.sub) : false;
}

export default async function SetPasswordPage() {
  const ask = await asks().catch(() => false);
  return (
    <AuthShell title="Set your password">
      <p className={styles.lead}>Choose a password (at least {PASSWORD_MIN_LENGTH} characters). You will use it with your email to sign in.</p>
      <SetPasswordForm asks={ask} />
    </AuthShell>
  );
}
