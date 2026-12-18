'use client';

import { useId, useRef, useState } from 'react';
import styles from './ds.module.css';

/**
 * The pattern for anything that cannot be undone: a marked card, then a dialog that needs a reason and the name typed.
 * A demonstration only; it changes nothing. Real actions also ask for a fresh two-step code and are written to the audit log.
 */
export function DangerDemo() {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const ready = reason.trim().length > 0 && name === 'Sample Gym' && /^\d{6}$/.test(code);
  return (
    <section aria-labelledby={id} className={`${styles.card} ${styles.danger}`}>
      <h2 id={id} className={styles.cardTitle}>Danger zone</h2>
      <p className={styles.note}>Delete Sample Gym and everything in it. This cannot be undone.</p>
      <button type="button" className={styles.dangerButton} onClick={() => dialog.current?.showModal()}>Delete workspace</button>
      <dialog ref={dialog} aria-label="Delete Sample Gym?" className={styles.dialog}>
        <form method="dialog">
          <p className={styles.cardTitle}>Delete Sample Gym?</p>
          <p className={styles.note}>12 clients lose their programs and history. This is recorded under Admin actions. (Sample: nothing is deleted.)</p>
          <label className={styles.field}>Reason<input value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <label className={styles.field}>Type Sample Gym to confirm<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className={styles.field}>Then enter the 6-digit code from your authenticator app<input inputMode="numeric" maxLength={6} autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} /></label>
          <div className={styles.buttonRow}>
            <button type="submit" className={styles.linkButton}>Cancel</button>
            <button type="submit" className={styles.dangerButton} disabled={!ready}>Delete</button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
