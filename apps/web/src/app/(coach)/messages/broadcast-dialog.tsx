'use client';

import { useId, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { BROADCAST_MAX_RECIPIENTS, broadcastAudienceProblem, broadcastSummary, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, TextAreaField, type AdaptiveDialogHandle } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { ClientPicker } from './client-picker';
import { sendBroadcast } from './group-actions';
import styles from './group.module.css';

/** Write one message to many clients: each gets it in their own chat, so replies stay private. Write, confirm, sent. */
export function BroadcastDialog({ clients, onClose }: { clients: { id: string; name: string }[]; onClose: () => void }) {
  const router = useRouter();
  const ref = useRef<AdaptiveDialogHandle>(null);
  const helpId = useId();
  const [everyone, setEveryone] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [body, setBody] = useState('');
  const [showLabel, setShowLabel] = useState(false);
  const [step, setStep] = useState<'write' | 'confirm' | 'done'>('write');
  const [summary, setSummary] = useState('');
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  // One request id per message and audience: retrying a send that may have arrived never sends it twice.
  const request = useRef<{ signature: string; id: string } | null>(null);

  // Ticks left over from a client removed meanwhile don't count.
  const ids = clients.filter((c) => picked.has(c.id)).map((c) => c.id);
  const count = everyone ? clients.length : ids.length;
  const problem: ErrorCode | null = broadcastAudienceProblem(count) ?? (body.trim() === '' ? 'message_empty' : null);
  const people = `${count} ${count === 1 ? 'client' : 'clients'}`;

  function send() {
    const clientIds = everyone ? null : ids;
    const signature = JSON.stringify([clientIds, body.trim(), showLabel]);
    if (request.current?.signature !== signature) request.current = { signature, id: crypto.randomUUID() };
    const requestId = request.current.id;
    setError(null);
    startTransition(async () => {
      try {
        const r = await sendBroadcast({ clientIds, body, requestId, showLabel });
        if (!r.ok) {
          setError(r.code);
          return;
        }
        setSummary(broadcastSummary(r.sent, r.skipped));
        setStep('done');
        router.refresh();
      } catch (e) {
        setError(failureCode(e, 'broadcast_failed'));
      }
    });
  }

  const footer =
    step === 'write' ? (
      <>
        <Button variant="secondary" onClick={() => ref.current?.requestClose()} phSafe>
          Cancel
        </Button>
        <Button onClick={() => setStep('confirm')} disabled={problem !== null} disabledReason="Pick who gets it and write a message" phSafe>
          Review
        </Button>
      </>
    ) : step === 'confirm' ? (
      <>
        <Button variant="secondary" onClick={() => setStep('write')} disabled={pending} phSafe>
          Back
        </Button>
        <Button onClick={send} pending={pending}>
          {pending ? 'Sending…' : `Send to ${people}`}
        </Button>
      </>
    ) : (
      <Button onClick={() => ref.current?.requestClose()} phSafe>
        Done
      </Button>
    );

  return (
    <AdaptiveDialog ref={ref} historyId="broadcast" title="Broadcast" titleSafe onClose={onClose} busy={pending} dirty={step !== 'done' && body.trim() !== ''} footer={footer}>
      {step === 'write' ? (
        <div className={styles.form}>
          <fieldset className={styles.audience}>
            <legend>Who gets it</legend>
            <label className={styles.choice}>
              <input type="radio" name="audience" checked={everyone} onChange={() => setEveryone(true)} />
              <span>{`All clients (${clients.length})`}</span>
            </label>
            <label className={styles.choice}>
              <input type="radio" name="audience" checked={!everyone} onChange={() => setEveryone(false)} />
              <span>Pick clients</span>
            </label>
          </fieldset>
          <p className={styles.caption}>{`A broadcast can go to at most ${BROADCAST_MAX_RECIPIENTS} clients, 5 times a day.`}</p>
          {everyone && clients.length > BROADCAST_MAX_RECIPIENTS ? <ErrorText code="broadcast_too_many" /> : null}
          {everyone ? null : <ClientPicker clients={clients} picked={picked} onChange={setPicked} max={BROADCAST_MAX_RECIPIENTS} />}
          <TextAreaField label="Message" value={body} maxLength={4000} rows={5} onChange={(e) => setBody(e.target.value)} />
          <label className={styles.choice}>
            <input type="checkbox" checked={showLabel} onChange={(e) => setShowLabel(e.target.checked)} aria-describedby={helpId} />
            <span>Mark it as a broadcast</span>
          </label>
          <p id={helpId} className={styles.caption}>
            On: clients see a “Broadcast” label. Off: it looks like any other message.
          </p>
        </div>
      ) : step === 'confirm' ? (
        <div className={styles.form}>
          <p>{`Send this to ${people}? Each gets it in their own chat with you, so replies stay private. Text only, and it can’t be unsent.`}</p>
          <blockquote className={styles.quote}>{body.trim()}</blockquote>
          {error ? <ErrorText code={error} /> : null}
        </div>
      ) : (
        <p role="status">{summary}</p>
      )}
    </AdaptiveDialog>
  );
}
