'use client';

import { useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, ErrorText } from '@/components/ui';
import styles from '@/components/admin.module.css';
import { FreshCodeField } from '@/components/fresh-code-field';
import { resetTwoStep } from './actions';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** SEC4: "Reset two-step sign-in" and its confirm dialog listing what goes. Owners only. */
export function ResetTwoStep({ userId, coachName, passkeys, authenticator }: { userId: string; coachName: string; passkeys: number; authenticator: boolean }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');
  const first = coachName.split(' ')[0] || 'They';

  async function reset() {
    setPending(true);
    setError(null);
    const result = await resetTwoStep(userId, needsCode ? code : undefined);
    setPending(false);
    if (!result.ok) {
      setCode('');
      if (result.needsCode) setNeedsCode(true);
      return setError(result.error);
    }
    setNeedsCode(false);
    dialog.current?.close();
    setDone(result.message);
    router.refresh();
  }

  return (
    <>
      <button
        type="button"
        className={styles.resetButton}
        onClick={() => {
          setError(null);
          setNeedsCode(false);
          setCode('');
          dialog.current?.showModal();
        }}
      >
        Reset two-step sign-in
      </button>
      {done ? <p role="status" className={styles.status}>✓ {done}</p> : null}
      <dialog ref={dialog} aria-labelledby={titleId} className={`${styles.dialog} ${styles.dialogWide}`}>
        <div className={styles.dialogForm}>
          <h2 id={titleId} className={styles.dialogTitle}>Reset two-step for {coachName}?</h2>
          <div className={styles.dangerBox}>
            <span className={styles.dangerText}>Removes:</span>
            <ul className={styles.dangerList}>
              <li>{plural(passkeys, 'passkey')}</li>
              <li>Authenticator app{authenticator ? '' : ' (not set up)'}</li>
              <li>Recovery codes</li>
              <li>Trusted devices (signs {first} out)</li>
            </ul>
          </div>
          <p className={styles.dialogText}>{first} sets it up again at next sign-in.</p>
          {needsCode ? <FreshCodeField value={code} onChange={setCode} /> : null}
          <p className={styles.panelNote}>This goes in the audit log.</p>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <div className={styles.dialogActions}>
            <Button type="button" variant="secondary" onClick={() => dialog.current?.close()}>Cancel</Button>
            <Button type="button" className={styles.dangerButton} pending={pending} onClick={() => void reset()}>Reset</Button>
          </div>
        </div>
      </dialog>
    </>
  );
}
