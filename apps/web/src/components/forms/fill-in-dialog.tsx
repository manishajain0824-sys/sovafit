'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import { smartFilter, type ErrorCode } from '@caltracker/shared';
import { AdaptiveDialog, Button, ErrorText, SearchBox, TextField, type AdaptiveDialogHandle } from '@/components/ui';
import { failureCode } from '@/lib/action-errors';
import { startFilledForm } from '@/app/(coach)/assessments/forms/filled/actions';
import { ClientPick, type PickClient } from './client-pick';
import { WHO_SOMEONE, WHO_TYPED, fillInTarget } from './fill-in-target';
import type { SendableForm } from './send-form-dialog';
import styles from './forms.module.css';

/**
 * Fill in myself (board QN9). From a form's ⋯ or preview: "Who is it for?" — find a client, or pick "Someone else"
 * (a walk-in or trial session) and type their name (saved Not linked, under Filled). From a client's Forms tab the
 * person is fixed, so it only asks which form. Start opens the fill-in screen.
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
  const [personName, setPersonName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const typed = query.trim().replace(/\s+/g, ' ');
  const shown = useMemo(() => (typed ? smartFilter(clients ?? [], typed, (c) => `${c.firstName} ${c.lastName}`) : (clients ?? [])), [clients, typed]);
  const formName = forms.find((f) => f.id === form)?.name;
  const someoneElse = who === WHO_SOMEONE;
  // What was typed in the search, offered as a new person when it isn't a client's exact name ("New person: “Ana”"),
  // like the Run an assessment box.
  const offerNew = typed.length > 0 && typed.length <= 80 && !(clients ?? []).some((c) => `${c.firstName} ${c.lastName}`.trim().toLowerCase() === typed.toLowerCase());

  const start = async () => {
    if (!form) return setError('form_pick_one');
    // "New person" only counts while it is offered (not once the search is empty or is a client's exact name).
    const picked = fillInTarget({ fixedClientId: client?.id, who: who === WHO_TYPED && !offerNew ? null : who, personName, typed });
    if (!picked.ok) return setError(picked.code);
    const target = picked.target;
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
  const pickSomeoneElse = () => {
    setWho(WHO_SOMEONE);
    setError(null);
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
      dirty={query.trim() !== '' || personName.trim() !== ''}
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
          // iPhone: "Someone else" first, then the search; larger: the search on top (CSS order).
          <div className={styles.whoList} role="radiogroup" aria-label="Who is it for?">
            <div className={styles.pickList}>
              <label className={`${styles.pick} ${styles.pickSomeone}`}>
                <span className={`${styles.pickAvatar} ${styles.pickAvatarNew}`} aria-hidden="true">
                  +
                </span>
                <span className={styles.pickText}>
                  <span className={styles.pickName}>Someone else</span>
                  <span className={styles.caption}>
                    <span className={styles.wideOnly}>A walk-in or trial session. </span>Type their name
                  </span>
                </span>
                <input type="radio" name="fill-who" checked={someoneElse} onChange={pickSomeoneElse} style={{ marginLeft: 'auto' }} />
              </label>
              {someoneElse ? (
                <TextField
                  label="Name"
                  value={personName}
                  onChange={(e) => {
                    setPersonName(e.target.value);
                    if (error === 'form_person_name') setError(null);
                  }}
                  maxLength={80}
                  autoComplete="off"
                  autoFocus
                  enterKeyHint="go"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void start();
                  }}
                  error={error === 'form_person_name' ? { code: error } : undefined}
                />
              ) : null}
            </div>
            <SearchBox value={query} onChange={setQuery} label="Find a client" placeholder="Find a client" className={styles.whoSearch} />
            <div className={styles.pickList}>
              {shown.length > 0 ? <p className={styles.kicker}>Clients</p> : null}
              {typed && shown.length === 0 ? <p className={styles.caption}>No clients match your search</p> : null}
              {shown.slice(0, 8).map((c) => (
                <ClientPick
                  key={c.id}
                  client={c}
                  name="fill-who"
                  checked={who === c.id}
                  onPick={() => {
                    setWho(c.id);
                    setError(null);
                  }}
                />
              ))}
              {offerNew ? (
                <>
                  <p className={styles.kicker}>Not in the app yet</p>
                  <label className={`${styles.pick} ${styles.pickSomeone}`}>
                    <span className={`${styles.pickAvatar} ${styles.pickAvatarNew}`} aria-hidden="true">
                      +
                    </span>
                    <span className={styles.pickText}>
                      <span className={styles.pickName}>{`New person: “${typed}”`}</span>
                      <span className={styles.caption}>Saved under this name</span>
                    </span>
                    <input
                      type="radio"
                      name="fill-who"
                      checked={who === WHO_TYPED}
                      onChange={() => {
                        setWho(WHO_TYPED);
                        setError(null);
                      }}
                      style={{ marginLeft: 'auto' }}
                    />
                  </label>
                </>
              ) : null}
            </div>
          </div>
        )}
        {error && error !== 'form_person_name' ? <ErrorText code={error} /> : null}
      </div>
    </AdaptiveDialog>
  );
}
