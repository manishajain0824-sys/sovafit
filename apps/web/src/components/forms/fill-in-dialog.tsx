'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import { smartFilter, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, SearchBox, type AdaptiveDialogHandle } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { startFilledForm } from '@/app/(coach)/assessments/forms/filled/actions';
import { ClientPick, type PickClient } from './client-pick';
import type { SendableForm } from './send-form-dialog';
import styles from './forms.module.css';

/**
 * Fill in myself (board QN9). From a form's ⋯ or preview: "Who is it for?" — pick a client, or type a name for someone
 * who isn't one yet (saved Not linked). From a client's Forms tab the person is fixed, so it only asks which form.
 * Start opens the fill-in screen.
 */
export function FillInDialog({
  forms,
  formId,
  client,
  clients,
  onClose,
}: {
  forms: SendableForm[];
  /** The form, when started from it (Library); else the coach picks one. */
  formId?: string;
  /** The client, when started from their Forms tab. */
  client?: PickClient;
  clients?: PickClient[];
  onClose: () => void;
}) {
  const router = useRouter();
  const ref = useRef<AdaptiveDialogHandle>(null);
  const [form, setForm] = useState<string | null>(formId ?? forms[0]?.id ?? null);
  const [query, setQuery] = useState('');
  const [who, setWho] = useState<string | null>(client?.id ?? null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const typed = query.trim().replace(/\s+/g, ' ');
  const shown = useMemo(() => (typed ? smartFilter(clients ?? [], typed, (c) => `${c.firstName} ${c.lastName}`) : (clients ?? [])), [clients, typed]);
  const formName = forms.find((f) => f.id === form)?.name;
  // A typed name picks "+ <name> · Not a client yet" unless a client is picked.
  const person = who === 'new' || (who === null && typed !== '' && !client) ? typed : null;

  const start = async () => {
    if (!form) return setError('form_pick_one');
    const target = client ? { clientId: client.id } : who && who !== 'new' ? { clientId: who } : person ? { personName: person } : null;
    if (!target) return setError('field_required');
    setPending(true);
    setError(null);
    try {
      const r = await startFilledForm(form, target);
      if (!r.ok) {
        setError(r.code);
        setPending(false);
        return;
      }
      await ref.current?.close();
      router.push(`/assessments/forms/filled/${r.id}`);
    } catch (e) {
      setError(failureCode(e, 'form_save_failed'));
      setPending(false);
    }
  };

  return (
    <AdaptiveDialog
      ref={ref}
      historyId="fill-in-myself"
      title={client ? 'Fill in myself' : 'Who is it for?'}
      titleSafe
      subtitle={client ? `${client.firstName} ${client.lastName}`.trim() : formName}
      onClose={onClose}
      busy={pending}
      footer={
        <>
          <Button variant="secondary" onClick={() => ref.current?.requestClose()} disabled={pending} phSafe>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void start()} pending={pending} phSafe>
            Start
          </Button>
        </>
      }
    >
      <div className={styles.dialogBody}>
        {client ? (
          <fieldset className={styles.pickList}>
            <legend className={styles.fieldLabel}>Form</legend>
            {forms.map((f) => (
              <label key={f.id} className={styles.pick}>
                <input type="radio" name="fill-form" checked={form === f.id} onChange={() => setForm(f.id)} />
                <span className={styles.pickText}>
                  <span className={styles.pickName}>{f.name}</span>
                  {form === f.id && f.outline ? <span className={styles.caption}>{f.outline}</span> : null}
                </span>
              </label>
            ))}
          </fieldset>
        ) : (
          <>
            <SearchBox
              value={query}
              onChange={(v) => {
                setQuery(v);
                if (who === 'new') setWho(null);
              }}
              label="Name or client"
              placeholder="Type a name or find a client"
            />
            <div className={styles.pickList} role="radiogroup" aria-label="Who is it for?">
              {typed ? (
                <label className={styles.pick}>
                  <span className={`${styles.pickAvatar} ${styles.pickAvatarNew}`} aria-hidden="true">
                    +
                  </span>
                  <span className={styles.pickText}>
                    <span className={styles.pickName}>{typed}</span>
                    <span className={styles.caption}>Not a client yet</span>
                  </span>
                  <input type="radio" name="fill-who" checked={person !== null} onChange={() => setWho('new')} style={{ marginLeft: 'auto' }} />
                </label>
              ) : null}
              {shown.length > 0 ? <p className={styles.kicker}>Clients</p> : null}
              {shown.slice(0, 8).map((c) => (
                <ClientPick key={c.id} client={c} name="fill-who" checked={who === c.id} onPick={() => setWho(c.id)} />
              ))}
            </div>
          </>
        )}
        {error ? <ErrorText code={error} /> : null}
      </div>
    </AdaptiveDialog>
  );
}
