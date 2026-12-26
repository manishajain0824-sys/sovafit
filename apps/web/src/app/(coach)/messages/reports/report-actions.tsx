'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { ErrorCode } from '@caltracker/shared';
import { Button, ErrorText } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { useConfirm } from '../../community/use-confirm';
import { resolveChatReport } from '../group-actions';
import styles from '../group.module.css';

/** `handledOnly`: the message is already gone (its sender deleted it, or a coach removed it), so there is nothing to remove or keep: one button. */
export function ChatReportActions({ reportId, handledOnly = false }: { reportId: string; handledOnly?: boolean }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const resolve = async (resolution: 'removed' | 'kept') => {
    const r = await resolveChatReport(reportId, resolution);
    if (r.ok) router.refresh();
    return r;
  };
  if (handledOnly) {
    return (
      <div className={cx(styles.inline, styles.reportActions)}>
        <Button
          variant="secondary"
          size="compact"
          pending={pending}
          onClick={() =>
            startTransition(async () => {
              setError(null);
              // The message is already gone, so this only closes the report.
              const r = await resolve('removed');
              if (!r.ok) setError(r.code);
            })
          }
          phSafe
        >
          Mark as handled
        </Button>
        {error ? <ErrorText code={error} /> : null}
      </div>
    );
  }
  return (
    <div className={cx(styles.inline, styles.reportActions)}>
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
