'use client';

import type { ErrorCode } from '@caltracker/shared';
import { usePageRefresh } from '@/lib/page-refresh';
import { useState, useTransition } from 'react';
import { amrapOnlyText, logSetCount, setProgressText, type WorkoutLogDoc, type UnitsLike } from '@caltracker/shared';
import { LocalDateTime } from '@/app/(coach-shell)/activity/local-date-time';
import { Button, Card, ErrorText } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { PlannedVsActual } from '@/app/(coach-shell)/log-shell/planned-vs-actual';
import { takeOverSession } from './actions';
import styles from './session.module.css';

/**
 * Someone else is logging this workout (single active logger): the client on their phone, or another coach. The
 * coach sees the progress live (the page's LiveRefresh re-renders it whenever the log changes, and moves on to the
 * finished log when they finish) and can take over (the phone then shows "Your coach is
 * logging this session" and stops editing) or just watch.
 */
export function ClientLogging({
  holder,
  log,
  units,
  done,
}: {
  /** Who logs it now: the client on their phone, or another coach of the workspace. */
  holder: { kind: 'client' | 'other_coach'; name: string };
  log: WorkoutLogDoc;
  units: UnitsLike;
  done: number;
}) {
  const refresh = usePageRefresh();
  const [viewing, setViewing] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  const counts = logSetCount(log);

  function takeOver() {
    setError(null);
    startTransition(async () => {
      try {
        const outcome = await takeOverSession(log.id);
        if (!outcome.ok) {
          setError(outcome.code);
          return;
        }
        refresh();
      } catch (e) {
        setError(failureCode(e, 'session_takeover_failed'));
      }
    });
  }

  return (
    <>
      <h1 className={styles.title}>{log.name}</h1>
      <Card className={styles.liveCard}>
        <p className={styles.liveHeading} role="status">
          {holder.kind === 'client' ? `${holder.name} is logging this now on their phone` : `${holder.name} (coach) is logging this session`}
        </p>
        <p className={styles.caption}>
          {amrapOnlyText(log) ?? `${setProgressText(done, counts.total)} done`} · last update <LocalDateTime iso={log.lastActivityAt} />
        </p>
        <p className={styles.caption}>
          {holder.kind === 'client'
            ? 'Only one of you can log it. Take over to log it here: their phone then shows “Your coach is logging this session” and stops editing.'
            : `Only one person can log it. Take over to log it here instead of ${holder.name}.`}
        </p>
        <div className={styles.actions}>
          <Button onClick={takeOver} pending={pending} className={styles.big}>
            {pending ? 'Taking over…' : 'Take over'}
          </Button>
          <Button variant="secondary" onClick={() => setViewing((v) => !v)} aria-expanded={viewing} className={styles.big}>
            {viewing ? 'Hide' : 'View only'}
          </Button>
          <Button variant="secondary" onClick={refresh} className={styles.big}>
            Refresh
          </Button>
        </div>
        {error ? <ErrorText code={error} /> : null}
      </Card>
      {viewing ? (
        <section aria-label="What they have logged so far" className={styles.viewOnly}>
          <PlannedVsActual log={log} units={units} swappedFrom={{}} />
        </section>
      ) : null}
    </>
  );
}
