'use client';

import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { checkSubscription, markHandled } from '@/app/(admin)/billing/actions';
import { checkedMessage, NOTE_MAX, noteProblem, rowView, type BillingListRow, type RowView, type Words } from '@/lib/billing-list';
import styles from './admin.module.css';
import { FreshCodeField } from './fresh-code-field';
import { LocalTime } from './local-time';
import { Pill } from './pill';
import { Button, ErrorText, TextAreaField } from './ui';

/** Brings a message into sight when it came up off the screen, or under the phone's tab bar. */
export function showMessage(el: Element | null | undefined) {
  if (!el) return;
  const { top, bottom } = el.getBoundingClientRect();
  if (top < 0 || bottom > window.innerHeight - 90) el.scrollIntoView({ block: 'center' });
}

/** The red box with a warning mark: something went wrong, or isn't allowed yet. */
export function AlertBox({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className={styles.attBad}>
      <i aria-hidden="true">⚠</i>
      <span>{children}</span>
    </p>
  );
}

function Said({ words }: { words: Words }) {
  return <>{words.map((w, i) => <Fragment key={i}>{typeof w === 'string' ? w : <LocalTime iso={w.at} kind={w.kind} />}</Fragment>)}</>;
}

/**
 * One row of "Needs attention": closed, what happened; opened, the ids, what to do and at most one button. `onDone` gets the
 * ✓ line, and shows the list as it is now. In the Delete coach window (`inDelete`) it starts opened.
 */
export function BillingRow({ row, inDelete = false, onDone, onStart }: {
  row: BillingListRow;
  inDelete?: boolean;
  onDone: (message: string) => void;
  onStart?: () => void;
}) {
  const view = rowView(row, inDelete);
  return (
    <details className={styles.attRow} open={inDelete || undefined} data-testid="billing-row" data-kind={row.kind}>
      <summary className={styles.attSum}>
        <svg width="1.125rem" height="1.125rem" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
        <span className={styles.attMain}>
          <span className={styles.attTop}>
            <b>{view.coach}</b>
            <Pill tone={view.tone}>{view.pill}</Pill>
            {row.happened_at ? <span className={styles.attWhen}><LocalTime iso={row.happened_at} kind="date" /></span> : null}
          </span>
          <span className={styles.attSay}><Said words={view.say} /></span>
          {view.last ? <span className={styles.attLast}>Razorpay’s last answer: <Said words={view.last} /></span> : null}
        </span>
      </summary>
      <div className={styles.attOpen}>
        {view.todo ? <p className={styles.attDo}>{view.todo}</p> : null}
        <dl>
          {view.facts.map((f, i) => (
            <div key={i}>
              <dt>{f.label}</dt>
              <dd>
                {'id' in f ? (
                  <>
                    <span className={styles.attId}>{f.id}</span>
                    <button type="button" className={styles.attCopy} aria-label={`Copy ${f.id}`} onClick={() => void navigator.clipboard.writeText(f.id)}>Copy</button>
                  </>
                ) : f.label === 'Our error' ? <span className={styles.attId}><Said words={f.words} /></span> : <Said words={f.words} />}
              </dd>
            </div>
          ))}
          {view.last ? <div><dt>Razorpay’s last answer</dt><dd><span><Said words={view.last} /></span></dd></div> : null}
        </dl>
        {view.action === 'check' && row.subscription_id ? (
          <Check view={view} subscriptionId={row.subscription_id} onDone={onDone} onStart={onStart} />
        ) : view.action === 'handle' && row.handle_kind && row.handle_id ? (
          <Handle view={view} kind={row.handle_kind} id={row.handle_id} onDone={onDone} />
        ) : view.note ? (
          <div className={styles.attActs}><span className={styles.panelNote}>{view.note}</span></div>
        ) : null}
      </div>
    </details>
  );
}

function Check({ view, subscriptionId, onDone, onStart }: { view: RowView; subscriptionId: string; onDone: (message: string) => void; onStart?: (() => void) | undefined }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');
  const message = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) showMessage(message.current);
  }, [error]);

  async function check() {
    if (busy) return;
    setBusy(true);
    setError(null);
    onStart?.();
    const result = await checkSubscription(subscriptionId, needsCode ? code : undefined).catch(() => null);
    setBusy(false);
    setCode('');
    if (!result?.ok) {
      setNeedsCode(Boolean(result?.needsCode));
      setError(result?.error ?? 'Something went wrong. Please try again.');
      return;
    }
    setNeedsCode(false);
    onDone(checkedMessage(view.coach, result));
  }

  return (
    <>
      {error ? <div ref={message}><AlertBox>{error}</AlertBox></div> : null}
      {needsCode ? (
        <form onSubmit={(e) => { e.preventDefault(); void check(); }}><FreshCodeField value={code} onChange={setCode} /></form>
      ) : null}
      <div className={styles.attActs}>
        <Button variant="secondary" pending={busy} className={styles.attBtn} onClick={() => void check()}>{busy ? 'Checking…' : 'Check with Razorpay'}</Button>
        <span className={styles.panelNote}>
          {view.note}
          {busy ? <> <span role="status">This can take a few seconds.</span></> : null}
        </span>
      </div>
    </>
  );
}

function Handle({ view, kind, id, onDone }: { view: RowView; kind: 'event' | 'receipt'; id: string; onDone: (message: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');

  function open() {
    setNote('');
    setNoteError(null);
    setError(null);
    setNeedsCode(false);
    setCode('');
    dialog.current?.showModal();
  }

  async function save() {
    const problem = noteProblem(note);
    setNoteError(problem);
    setError(null);
    if (problem) return;
    setBusy(true);
    const result = await markHandled({ kind, id, note, code: needsCode ? code : undefined }).catch(() => null);
    setBusy(false);
    setCode('');
    if (!result?.ok) {
      if (result?.needsCode) setNeedsCode(true);
      setError(result?.error ?? 'Something went wrong. Please try again.');
      return;
    }
    dialog.current?.close();
    onDone(`${view.coach}: ${result.message}`);
  }

  return (
    <div className={styles.attActs}>
      <Button variant="secondary" className={styles.attBtn} onClick={open}>Mark handled</Button>
      <span className={styles.panelNote}>{view.note}</span>
      <dialog ref={dialog} aria-labelledby={titleId} className={styles.dialog} onCancel={(e) => { if (busy) e.preventDefault(); }}>
        <form noValidate={!needsCode} onSubmit={(e) => { e.preventDefault(); void save(); }} className={styles.dialogForm}>
          <h2 id={titleId} className={styles.dialogTitle}>Mark as handled?</h2>
          <div className={styles.dialogBody}>
            <p className={styles.dialogText}><b>{view.coach}</b> · {view.pill}</p>
            <p className={styles.dialogText}>
              The row leaves the list. Nothing changes at Razorpay{kind === 'receipt' ? ', and the receipt isn’t sent' : ''}. You can’t undo this.
            </p>
            <TextAreaField
              label="What did you do?"
              hint="3 to 500 letters. No card or contact details."
              rows={3}
              maxLength={NOTE_MAX}
              value={note}
              readOnly={busy}
              onChange={(e) => setNote(e.target.value)}
              {...(noteError ? { error: noteError } : {})}
            />
          </div>
          {needsCode ? <FreshCodeField value={code} onChange={setCode} /> : null}
          <p className={styles.panelNote}>This goes in the audit log.</p>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <div className={styles.dialogActions}>
            <Button variant="secondary" disabled={busy} onClick={() => dialog.current?.close()}>Cancel</Button>
            <Button type="submit" pending={busy}>{busy ? 'Saving…' : 'Mark handled'}</Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
