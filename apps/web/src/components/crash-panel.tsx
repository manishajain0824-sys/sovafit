'use client';

import { Button, ButtonLink, ErrorText } from '@/components/ui';
import { useCrashRecovery } from '@/lib/use-crash-recovery';
import styles from './crash-panel.module.css';

/**
 * What a page shows when it crashed while drawing (an error.tsx boundary). Reports the crash to PostHog error
 * tracking (type and stack only, never the message; nothing when usage statistics are off) and offers a retry.
 * A tab from before a deploy that needs code that is gone loads itself afresh instead (useCrashRecovery).
 */
export function CrashPanel({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { reloading, retry } = useCrashRecovery(error, reset);
  if (reloading) return null;
  return (
    <div className={styles.panel}>
      <h1 className={styles.heading} data-ph-safe="">This page hit a problem</h1>
      <ErrorText code="server_error" className={styles.text} />
      <div className={styles.actions}>
        <Button onClick={retry}>Try again</Button>
        <ButtonLink href="/home" variant="secondary">Go to Home</ButtonLink>
      </div>
    </div>
  );
}
