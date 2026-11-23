import { PASSWORD_MIN_LENGTH } from '@caltracker/shared';
import { AuthShell } from '@/components/ui';
import { SetPasswordForm } from './set-password-form';
import styles from '../sign-in/sign-in.module.css';

export default function SetPasswordPage() {
  return (
    <AuthShell title="Set your password">
      <p className={styles.lead}>Choose a password (at least {PASSWORD_MIN_LENGTH} characters). You will use it with your email to sign in.</p>
      <SetPasswordForm />
    </AuthShell>
  );
}
