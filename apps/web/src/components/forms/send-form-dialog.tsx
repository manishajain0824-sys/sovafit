'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { FORM_NOTE_MAX, smartFilter, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, SearchBox, SearchEmpty, type AdaptiveDialogHandle } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { sendForm } from '@/app/(coach)/clients/[clientId]/forms-actions';
import { BellIcon } from './form-icons';
import styles from './forms.module.css';

export type SendableForm = { id: string; name: string; outline: string | null };
export type SendClient = { id: string; firstName: string; lastName: string };

/**
 * "Send a form" (board QN5): pick a form, add an optional note, send. One step. From the client's Forms tab the client
 * is fixed; from Assessments › Forms (a row's Send, or "Send to a client") the form is fixed and the coach picks the client
 * with the shared smart search. The client gets a push and a tile on Today.
 */
export function SendFormDialog({
  forms,
  client,
  clients,
  initialFormId,
  onSent,
  onClose,
}: {
  forms: SendableForm[];
  /** Fixed client (the client's Forms tab). */
  client?: SendClient;
  /** Clients to pick from (Assessments › Forms). */
  clients?: SendClient[];
  initialFormId?: string | null;
  onSent: (formId: string, client: SendClient) => void;
  onClose: () => void;
}) {
  const ref = useRef<AdaptiveDialogHandle>(null);
  const noteId = useId();
  const [formId, setFormId] = useState<string | null>(initialFormId ?? forms[0]?.id ?? null);
  const [clientId, setClientId] = useState<string | null>(client?.id ?? null);
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const picked = client ?? clients?.find((c) => c.id === clientId) ?? null;
  const shownClients = useMemo(() => {
    const all = clients ?? [];
    return query.trim() ? smartFilter(all, query, (c) => `${c.firstName} ${c.lastName}`) : all;
  }, [clients, query]);
  const fixedForm = !client && initialFormId ? forms.find((f) => f.id === initialFormId) : undefined;

  const send = async () => {
    if (!formId) return setError('form_pick_one');
    if (!picked) return setError('assign_none_selected');
    setPending(true);
    setError(null);
    try {
      const r = await sendForm(picked.id, formId, note);
      if (!r.ok) {
        setError(r.code);
        setPending(false);
        return;
      }
      await ref.current?.close();
      onSent(r.id, picked);
    } catch (e) {
      setError(failureCode(e, 'form_send_failed'));
      setPending(false);
    }
  };

  return (
    <AdaptiveDialog
      ref={ref}
      historyId="send-form"
      title="Send a form"
      titleSafe
      subtitle={client ? <span>{`${client.firstName} ${client.lastName}`.trim()}</span> : fixedForm ? <span>{fixedForm.name}</span> : undefined}
      onClose={onClose}
      busy={pending}
      dirty={note.trim() !== ''}
      noKeyboardOnTouch
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void send()} pending={pending} phSafe>
            Send form
          </Button>
        </>
      }
    >
      <div className={styles.dialogBody}>
        {clients ? (
          <fieldset className={styles.pickList}>
            <legend className={styles.fieldLabel}>Client</legend>
            <SearchBox value={query} onChange={setQuery} label="Search clients" placeholder="Search clients" />
            {shownClients.length === 0 && query.trim() ? (
              <SearchEmpty things="clients" query={query} onClear={() => setQuery('')} />
            ) : null}
            {shownClients.slice(0, 8).map((c) => (
              <label key={c.id} className={styles.pick}>
                <input type="radio" name="send-form-client" checked={clientId === c.id} onChange={() => setClientId(c.id)} />
                <span className={styles.pickText}>
                  <span className={styles.pickName}>{`${c.firstName} ${c.lastName}`.trim()}</span>
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
        {fixedForm ? null : (
          <fieldset className={styles.pickList}>
            <legend className={styles.fieldLabel}>Form</legend>
            {forms.length === 0 ? <p className={styles.caption}>No forms yet. Make one in Assessments › Forms.</p> : null}
            {forms.map((f) => (
              <label key={f.id} className={styles.pick}>
                <input type="radio" name="send-form-form" checked={formId === f.id} onChange={() => setFormId(f.id)} />
                <span className={styles.pickText}>
                  <span className={styles.pickName}>{f.name}</span>
                  {formId === f.id && f.outline ? <span className={styles.caption}>{f.outline}</span> : null}
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <div className={styles.dialogBody} style={{ gap: 'var(--ct-space-2)' }}>
          <div className={styles.fieldHead}>
            <label htmlFor={noteId} className={styles.fieldLabel}>
              Note
            </label>
            <span className={styles.caption}>optional</span>
          </div>
          <textarea
            id={noteId}
            className={styles.note}
            value={note}
            maxLength={FORM_NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            placeholder={picked ? `Hi ${picked.firstName}, a few questions so I can plan your training.` : 'A few questions so I can plan your training.'}
          />
          <p className={styles.hint}>
            <BellIcon size={14} />
            {picked ? `${picked.firstName} gets a push and a tile on Today.` : 'They get a push and a tile on Today.'}
          </p>
        </div>
        {error ? <ErrorText code={error} /> : null}
      </div>
    </AdaptiveDialog>
  );
}
