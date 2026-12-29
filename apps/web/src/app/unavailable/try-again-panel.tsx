'use client';

import { Button, ErrorText } from '@/components/ui';
import styles from '@/components/crash-panel.module.css';

/** The crash panel's look (components/crash-panel.tsx). "Try again" loads the address again, so the check runs again. */
export function TryAgainPanel() {
  return (
    <main className={styles.panel}>
      <h1 className={styles.heading}>This page hit a problem</h1>
      <ErrorText code="coach_gate_unavailable" className={styles.text} />
      <div className={styles.actions}>
        <Button onClick={() => window.location.reload()} phSafe>Try again</Button>
      </div>
    </main>
  );
}
