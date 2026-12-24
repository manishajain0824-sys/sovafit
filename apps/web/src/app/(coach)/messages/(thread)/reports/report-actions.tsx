'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { ErrorCode } from '@caltracker/shared';
import { Button, ErrorText } from '@/components/ui';
import { useConfirm } from '../../../community/use-confirm';
import { resolveChatReport } from '../../group-actions';
import styles from '../../group.module.css';

export function ChatReportActions({ reportId }: { reportId: string }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const resolve = async (resolution: 'removed' | 'kept') => {
    const r = await resolveChatReport(reportId, resolution);
    if (r.ok) router.refresh();
    return r;
  };
  return (
    <div className={styles.inline}>
      <Button
        variant="secondary"
        size="compact"
        disabled={pending}
        onClick={() =>
          confirm.ask({
            historyId: `remove-chat-report-${reportId}`,
            title: 'Remove this message?',
            body: 'Its text and photos go for everyone in the group.',
            confirmLabel: 'Remove message',
            onConfirm: () => resolve('removed'),
          })
        }
        phSafe
      >
        Remove message
      </Button>
      <Button
        variant="secondary"
        size="compact"
        pending={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const r = await resolve('kept');
            if (!r.ok) setError(r.code);
          })
        }
        phSafe
      >
        Keep
      </Button>
      {error ? <ErrorText code={error} /> : null}
      {confirm.dialog}
    </div>
  );
}
