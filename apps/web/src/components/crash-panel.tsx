'use client';

import { useEffect } from 'react';
import { Button, ButtonLink, ErrorText } from '@/components/ui';
import { reportClientError } from '@/lib/analytics/client';
import styles from './crash-panel.module.css';

/**
 * What a page shows when it crashed while drawing (an error.tsx boundary). Reports the crash to PostHog error
 * tracking (type and stack only, never the message; nothing when usage statistics are off) and offers a retry.
 */
export function CrashPanel({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportClientError(error, 'page:boundary');
  }, [error]);
  return (
    <div className={styles.panel}>
      <h1 className={styles.heading} data-ph-safe="">This page hit a problem</h1>
      <ErrorText code="server_error" className={styles.text} />
      <div className={styles.actions}>
        <Button onClick={reset}>Try again</Button>
        <ButtonLink href="/home" variant="secondary">Go to Home</ButtonLink>
      </div>
    </div>
  );
}
