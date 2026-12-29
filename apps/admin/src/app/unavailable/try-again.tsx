'use client';

import { AuthShell, Button, ErrorText } from '@/components/ui';
import { MESSAGES } from '@/lib/admin-security/fresh';
import styles from '../auth.module.css';

/** Nobody knows whether the visitor is signed in, so the page stays shut. The button loads the address again. */
export function TryAgain() {
  return (
    <AuthShell title="This page hit a problem">
      <ErrorText>{MESSAGES.unreachable}</ErrorText>
      <Button className={styles.submit} onClick={() => window.location.reload()}>Try again</Button>
    </AuthShell>
  );
}
