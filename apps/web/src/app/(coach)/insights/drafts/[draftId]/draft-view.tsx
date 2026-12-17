'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Button, ErrorText, PainterCard, SectionLabel, TextAreaField } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { DRAFT_MESSAGE_MAX, draftMessageIssue, summaryTiles, type DraftRow } from '@/lib/insights';
import type { Units } from '@caltracker/shared';
import { useAfterAction } from '@/lib/page-refresh';
import { actOnDraft } from '../../actions';
import styles from '../../insights.module.css';

type Done = 'sent' | 'saved' | 'discarded' | null;

/**
 * The weekly draft screen (mockup 3). The summary is for the coach only and never goes in the message. Send is the only
 * way the message reaches the client; Save draft keeps edits; Discard drops it. A draft already sent or discarded is
 * shown read-only.
 */
export function DraftView({ draft, firstName, units }: { draft: DraftRow; firstName: string; units: Units }) {
  const router = useRouter();
  const after = useAfterAction();
  const busy = useRef(false);
  const [message, setMessage] = useState(draft.message);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<Done>(draft.status === 'sent' ? 'sent' : draft.status === 'discarded' ? 'discarded' : null);
  const [error, setError] = useState<ReturnType<typeof failureCode> | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const issue = draftMessageIssue(message);
  const locked = draft.status !== 'draft' || done === 'sent' || done === 'discarded';

  async function run(action: 'save' | 'send' | 'discard') {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      const r = await actOnDraft(action === 'discard' ? { id: draft.id, action } : { id: draft.id, action, message });
      if (!r.ok) {
        setError(r.code);
        return;
      }
      setConfirmDiscard(false);
      setDone(action === 'send' ? 'sent' : action === 'save' ? 'saved' : 'discarded');
      await after();
      if (action !== 'save') router.push('/insights');
    } catch (e) {
      setError(failureCode(e, 'draft_save_failed'));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <div className={styles.page}>
      <p className={styles.banner} data-testid="draft-banner">
        {draft.status === 'sent' || done === 'sent' ? `Sent to ${firstName}.` : draft.status === 'discarded' || done === 'discarded' ? 'Discarded. Nothing was sent.' : `Draft. Not sent to ${firstName} yet.`}
      </p>

      <PainterCard variant="l1">
        <SectionLabel>Summary from their data (only you see this)</SectionLabel>
        <dl className={styles.tiles} data-testid="draft-summary">
          {summaryTiles(draft.summary, units).map((t) => (
            <div key={t.label} className={styles.tile}>
              <dt>{t.label}</dt>
              <dd>{t.value}</dd>
            </div>
          ))}
        </dl>
      </PainterCard>

      <PainterCard variant="l1">
        <TextAreaField
          label={`Message to ${firstName} (you can edit)`}
          rows={8}
          value={message}
          disabled={locked}
          onChange={(e) => {
            setMessage(e.target.value);
            setDone(null);
          }}
          hint={`${[...message].length} of ${DRAFT_MESSAGE_MAX}`}
        />
        <p className={styles.help}>Template: Weekly check-in. The summary numbers stay with you. Not in the message.</p>
        {error ? <ErrorText code={error} /> : null}
        <p className={styles.caption} aria-live="polite">
          {done === 'saved' ? 'Draft saved' : ''}
        </p>
        {!locked ? (
          <div className={styles.actions}>
            <Button variant="primary" size="compact" pending={pending} disabled={issue !== null} disabledReason={issue ?? undefined} onClick={() => void run('send')}>
              Send to {firstName}
            </Button>
            <Button variant="secondary" size="compact" disabled={pending || issue !== null} onClick={() => void run('save')}>
              Save draft
            </Button>
            {confirmDiscard ? (
              <>
                <Button variant="secondary" size="compact" disabled={pending} onClick={() => void run('discard')}>
                  Yes, discard
                </Button>
                <Button variant="quiet" size="compact" disabled={pending} onClick={() => setConfirmDiscard(false)}>
                  Keep
                </Button>
              </>
            ) : (
              <Button variant="quiet" size="compact" disabled={pending} onClick={() => setConfirmDiscard(true)}>
                Discard
              </Button>
            )}
          </div>
        ) : null}
      </PainterCard>
    </div>
  );
}
