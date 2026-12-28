'use client';

import { Button, ErrorText } from '@/components/ui';
import { useCrashRecovery } from '@/lib/use-crash-recovery';
import styles from './messages.module.css';

/**
 * Shown when the inbox or a conversation can't load (the server threw). "Try again" asks Next to render it again. A tab
 * from before a deploy that needs code that is gone loads itself afresh instead (useCrashRecovery).
 */
export default function MessagesError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { reloading, retry } = useCrashRecovery(error, reset);
  if (reloading) return null;
  return (
    <div className={styles.errorPanel}>
      <h1 className={styles.heading} data-ph-safe="">Couldn&apos;t load messages</h1>
      <ErrorText code="messages_load_failed" className={styles.errorText} />
      <Button onClick={retry}>Try again</Button>
    </div>
  );
}
