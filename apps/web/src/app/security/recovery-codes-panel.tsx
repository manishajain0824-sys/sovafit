'use client';

import { useState } from 'react';
import { Button } from '@/components/ui';
import { recoveryCodesText } from '@/lib/coach-security/recovery-codes';
import styles from './security.module.css';

/**
 * SEC2 step 3 (and Profile › New codes): the ten codes, Copy and Download, and "I saved them", which unlocks only
 * after Copy or Download so nobody taps past it without keeping them.
 */
export function RecoveryCodesPanel({ codes, email, onSaved, pending }: { codes: string[]; email: string; onSaved: () => void; pending?: boolean }) {
  const [kept, setKept] = useState<'copied' | 'downloaded' | null>(null);
  const text = recoveryCodesText(codes, email);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setKept('copied');
    } catch {
      // Clipboard blocked (an old browser, or no permission): Download still works.
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'caltracker-recovery-codes.txt';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setKept('downloaded');
  }

  return (
    <div className={styles.form}>
      <ul className={styles.codes} aria-label="Recovery codes" data-ph-block="">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className={styles.codeActions}>
        <Button type="button" variant="secondary" onClick={() => void copy()}>Copy</Button>
        <Button type="button" variant="secondary" onClick={download}>Download</Button>
      </div>
      <p className={styles.done} role="status">{kept === 'copied' ? 'Copied.' : kept === 'downloaded' ? 'Downloaded.' : ''}</p>
      <Button type="button" onClick={onSaved} disabled={!kept} pending={pending ?? false} className={styles.full}>
        I saved them
      </Button>
    </div>
  );
}
