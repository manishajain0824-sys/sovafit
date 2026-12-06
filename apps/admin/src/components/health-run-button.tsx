'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import styles from './admin.module.css';
import { runHealthCheck } from '@/app/(admin)/overview/actions';

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={styles.linkButton} disabled={pending}>
      {pending ? 'Running…' : 'Run now'}
    </button>
  );
}

/** Run now, with feedback: "Running…" while it works, then what happened. */
export function HealthRunButton() {
  const [state, action] = useActionState(runHealthCheck, 'idle');
  return (
    <form action={action} className={styles.healthRun}>
      <Submit />
      <span role="status" className={styles.panelNote}>
        {state === 'ran' ? 'Checked just now' : state === 'recent' ? 'Ran less than a minute ago. Try again shortly.' : ''}
      </span>
    </form>
  );
}
