'use client';

import { useEffect } from 'react';
import { Button, ErrorText } from '@/components/ui';
import { reportClientError } from '@/lib/analytics/client';
import styles from './messages.module.css';

/** Shown when the inbox or a conversation can't load (the server threw). "Try again" asks Next to render it again. */
export default function MessagesError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportClientError(error, 'page:boundary');
  }, [error]);
  return (
    <div className={styles.errorPanel}>
      <h1 className={styles.heading} data-ph-safe="">Couldn&apos;t load messages</h1>
      <ErrorText code="messages_load_failed" className={styles.errorText} />
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
